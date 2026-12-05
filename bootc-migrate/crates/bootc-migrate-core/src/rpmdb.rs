//! Read an rpm database without the `rpm` binary.
//!
//! The software report compares the host against the target image's
//! packages. A Debian or Arch host has no `rpm`, so the target's
//! `rpmdb.sqlite` is read here: each row of its `Packages` table is an rpm
//! header blob, and only the name and file list are needed.

use crate::software_report::InstalledPackage;
use anyhow::{Context, Result, bail, ensure};
use sqlite::{Connection, OpenFlags, State};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

const TAG_NAME: u32 = 1000;
const TAG_DIRINDEXES: u32 = 1116;
const TAG_BASENAMES: u32 = 1117;
const TAG_DIRNAMES: u32 = 1118;

const TYPE_INT32: u32 = 4;
const TYPE_STRING: u32 = 6;
const TYPE_STRING_ARRAY: u32 = 8;

const HEADER_SIZE: usize = 8;
const INDEX_ENTRY_SIZE: usize = 16;

struct Entry {
    tag: u32,
    kind: u32,
    offset: usize,
    count: usize,
}

fn be32(bytes: &[u8], at: usize) -> Result<u32> {
    let slice = bytes
        .get(at..at + 4)
        .context("rpm header is shorter than its index says")?;
    Ok(u32::from_be_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

fn strings(data: &[u8], offset: usize, count: usize) -> Result<Vec<String>> {
    ensure!(
        count <= data.len().saturating_sub(offset),
        "rpm header string count exceeds its data"
    );
    let mut out = Vec::new();
    let mut at = offset;
    for _ in 0..count {
        let rest = data
            .get(at..)
            .context("rpm header string runs past its data")?;
        let end = rest
            .iter()
            .position(|b| *b == 0)
            .context("rpm header string is not terminated")?;
        out.push(String::from_utf8_lossy(&rest[..end]).into_owned());
        at += end + 1;
    }
    Ok(out)
}

/// Parse one header blob as stored in `rpmdb.sqlite` (no lead, no magic).
fn parse_header(blob: &[u8]) -> Result<InstalledPackage> {
    let index_len = be32(blob, 0)? as usize;
    let data_len = be32(blob, 4)? as usize;
    let index = blob.get(HEADER_SIZE..).context("rpm header is truncated")?;
    ensure!(
        index_len <= index.len() / INDEX_ENTRY_SIZE,
        "rpm header index is truncated"
    );
    let (index, data) = index.split_at(index_len * INDEX_ENTRY_SIZE);
    let data = data
        .get(..data_len)
        .context("rpm header data is truncated")?;
    let mut entries = Vec::with_capacity(index_len);
    for entry in index.as_chunks::<INDEX_ENTRY_SIZE>().0 {
        entries.push(Entry {
            tag: be32(entry, 0)?,
            kind: be32(entry, 4)?,
            offset: be32(entry, 8)? as usize,
            count: be32(entry, 12)? as usize,
        });
    }
    let find = |tag: u32, kind: u32| entries.iter().find(|e| e.tag == tag && e.kind == kind);

    let Some(name) = find(TAG_NAME, TYPE_STRING) else {
        bail!("rpm header has no name");
    };
    let name = strings(data, name.offset, 1)?.remove(0);

    ensure!(!name.is_empty(), "rpm header has an empty name");

    let mut files = Vec::new();
    if let (Some(base), Some(dirs), Some(index)) = (
        find(TAG_BASENAMES, TYPE_STRING_ARRAY),
        find(TAG_DIRNAMES, TYPE_STRING_ARRAY),
        find(TAG_DIRINDEXES, TYPE_INT32),
    ) {
        let basenames = strings(data, base.offset, base.count)?;
        let dirnames = strings(data, dirs.offset, dirs.count)?;
        let dir_indexes = data
            .get(index.offset..)
            .context("rpm header directory indexes are truncated")?;
        ensure!(
            base.count == index.count && index.count <= dir_indexes.len() / 4,
            "rpm header directory index count does not match the file list"
        );
        for (i, basename) in basenames.iter().enumerate() {
            let dir = be32(dir_indexes, i * 4)? as usize;
            let dir = dirnames
                .get(dir)
                .context("rpm header directory index is out of range")?;
            files.push(format!("{dir}{basename}"));
        }
    }
    Ok(InstalledPackage { name, files })
}

fn database_file(root: &Path, path: &Path) -> io::Result<PathBuf> {
    let source = path.canonicalize()?;
    if !source.starts_with(root) || !source.metadata()?.is_file() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "RPM database entry must be a regular file inside the target",
        ));
    }
    Ok(source)
}

/// Read every package in the target database, sorted by name.
pub(crate) fn read_sqlite(root: &Path, dbpath: &str) -> Result<Vec<InstalledPackage>> {
    let root = root
        .canonicalize()
        .with_context(|| format!("resolving {}", root.display()))?;
    let dbpath = root.join(dbpath);
    let file = dbpath.join("rpmdb.sqlite");
    // Open a scratch copy so SQLite can read pending transactions without writing
    // sidecar files into the target image. SQLite rebuilds the shared-memory index.
    let scratch = tempfile::tempdir().context("creating a scratch dir for the rpm database")?;
    let scratch_db = scratch.path().join("rpmdb.sqlite");
    database_file(&root, &file)
        .and_then(|source| fs::copy(source, &scratch_db))
        .with_context(|| format!("copying {}", file.display()))?;
    let wal = dbpath.join("rpmdb.sqlite-wal");
    match database_file(&root, &wal) {
        Ok(source) => {
            fs::copy(source, scratch.path().join("rpmdb.sqlite-wal"))
                .with_context(|| format!("copying {}", wal.display()))?;
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => {}
        Err(error) => return Err(error).with_context(|| format!("resolving {}", wal.display())),
    }

    let connection = Connection::open_with_flags(scratch_db, OpenFlags::new().with_read_only())
        .with_context(|| format!("opening {}", file.display()))?;
    let mut statement = connection
        .prepare("SELECT blob FROM Packages")
        .context("reading the Packages table")?;
    let mut packages = Vec::new();
    while statement.next()? == State::Row {
        let blob: Vec<u8> = statement.read(0)?;
        let package = parse_header(&blob)?;
        if package.name != "gpg-pubkey" {
            packages.push(package);
        }
    }
    packages.sort_by(|left, right| left.name.cmp(&right.name));
    Ok(packages)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    /// Build a header blob from (tag, type, count, data bytes) entries.
    fn header(entries: &[(u32, u32, u32, Vec<u8>)]) -> Vec<u8> {
        let mut index = Vec::new();
        let mut data = Vec::new();
        for (tag, kind, count, bytes) in entries {
            if *kind == TYPE_INT32 {
                data.resize(data.len().next_multiple_of(4), 0);
            }
            index.extend_from_slice(&tag.to_be_bytes());
            index.extend_from_slice(&kind.to_be_bytes());
            index.extend_from_slice(&(data.len() as u32).to_be_bytes());
            index.extend_from_slice(&count.to_be_bytes());
            data.extend_from_slice(bytes);
        }
        let mut blob = Vec::new();
        blob.extend_from_slice(&(entries.len() as u32).to_be_bytes());
        blob.extend_from_slice(&(data.len() as u32).to_be_bytes());
        blob.extend(index);
        blob.extend(data);
        blob
    }

    fn cstrings(values: &[&str]) -> Vec<u8> {
        values
            .iter()
            .flat_map(|v| v.bytes().chain(std::iter::once(0)))
            .collect()
    }

    pub(crate) fn package_blob(name: &str, dirs: &[&str], files: &[(&str, u32)]) -> Vec<u8> {
        let basenames: Vec<&str> = files.iter().map(|(b, _)| *b).collect();
        let indexes: Vec<u8> = files.iter().flat_map(|(_, d)| d.to_be_bytes()).collect();
        header(&[
            (TAG_NAME, TYPE_STRING, 1, cstrings(&[name])),
            (
                TAG_BASENAMES,
                TYPE_STRING_ARRAY,
                basenames.len() as u32,
                cstrings(&basenames),
            ),
            (
                TAG_DIRNAMES,
                TYPE_STRING_ARRAY,
                dirs.len() as u32,
                cstrings(dirs),
            ),
            (TAG_DIRINDEXES, TYPE_INT32, files.len() as u32, indexes),
        ])
    }

    #[test]
    fn header_yields_name_and_joined_file_paths() {
        let blob = package_blob(
            "cowsay",
            &["/usr/bin/", "/usr/share/cowsay/"],
            &[("cowsay", 0), ("default.cow", 1)],
        );
        let package = parse_header(&blob).unwrap();
        assert_eq!(package.name, "cowsay");
        assert_eq!(
            package.files,
            ["/usr/bin/cowsay", "/usr/share/cowsay/default.cow"]
        );
    }

    #[test]
    fn malformed_headers_are_rejected() {
        let blob = package_blob("cowsay", &["/usr/bin/"], &[("cowsay", 0)]);
        let mut bad_index_count = blob.clone();
        bad_index_count[..4].copy_from_slice(&u32::MAX.to_be_bytes());
        let mut bad_string_count = blob.clone();
        let basename_count = HEADER_SIZE + INDEX_ENTRY_SIZE + 12;
        bad_string_count[basename_count..basename_count + 4]
            .copy_from_slice(&u32::MAX.to_be_bytes());
        let bad_directory = package_blob("cowsay", &["/usr/bin/"], &[("cowsay", 1)]);
        for malformed in [
            &blob[..blob.len() - 3],
            &blob[..6],
            &bad_index_count,
            &bad_string_count,
            &bad_directory,
        ] {
            assert!(parse_header(malformed).is_err());
        }
    }

    pub(crate) fn create_database(path: &Path) -> Connection {
        let connection = Connection::open(path.join("rpmdb.sqlite")).unwrap();
        connection
            .execute(
                "CREATE TABLE Packages (hnum INTEGER PRIMARY KEY AUTOINCREMENT, blob BLOB NOT NULL)",
            )
            .unwrap();
        connection
    }

    pub(crate) fn insert_package(connection: &Connection, blob: &[u8]) {
        let mut statement = connection
            .prepare("INSERT INTO Packages (blob) VALUES (?1)")
            .unwrap();
        statement.bind((1, blob)).unwrap();
        assert_eq!(statement.next().unwrap(), State::Done);
    }

    #[test]
    fn database_links_must_stay_inside_the_target() {
        let target = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        drop(create_database(outside.path()));
        let path = target.path().join("rpmdb.sqlite");
        std::os::unix::fs::symlink(outside.path().join("rpmdb.sqlite"), &path).unwrap();
        assert!(read_sqlite(target.path(), "").is_err());

        fs::remove_file(path).unwrap();
        drop(create_database(target.path()));
        std::os::unix::fs::symlink(
            outside.path().join("rpmdb.sqlite"),
            target.path().join("rpmdb.sqlite-wal"),
        )
        .unwrap();
        assert!(read_sqlite(target.path(), "").is_err());
    }

    #[test]
    fn sqlite_database_reads_packages_with_and_without_wal() {
        for wal in [false, true] {
            let dir = tempfile::tempdir().unwrap();
            let connection = create_database(dir.path());
            if wal {
                connection
                    .execute("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0;")
                    .unwrap();
            }

            for blob in [
                package_blob("zsh", &["/usr/bin/"], &[("zsh", 0)]),
                package_blob("gpg-pubkey", &[], &[]),
                package_blob("bash", &["/usr/bin/"], &[("bash", 0)]),
            ] {
                insert_package(&connection, &blob);
            }

            let database = dir.path().join("rpmdb.sqlite");
            let before = fs::read(&database).unwrap();
            if wal {
                // A copy without the WAL must see no packages.
                let without_wal = tempfile::tempdir().unwrap();
                fs::copy(&database, without_wal.path().join("rpmdb.sqlite")).unwrap();
                assert!(read_sqlite(without_wal.path(), "").unwrap().is_empty());
            }
            // Keep the connection open so SQLite cannot checkpoint the WAL on close.
            let packages = read_sqlite(dir.path(), "").unwrap();
            let names: Vec<&str> = packages.iter().map(|p| p.name.as_str()).collect();
            assert_eq!(names, ["bash", "zsh"]);
            assert_eq!(packages[0].files, ["/usr/bin/bash"]);
            assert_eq!(fs::read(database).unwrap(), before);
        }
    }
}
