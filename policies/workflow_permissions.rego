package main

deny_workflow_write_all contains msg if {
	input.permissions == "write-all"
	msg := "Replace workflow permissions: write-all with the permissions the workflow needs."
}

deny_job_write_all contains msg if {
	some name, job in input.jobs
	job.permissions == "write-all"
	msg := sprintf("Replace permissions: write-all in job %q with the permissions the job needs.", [name])
}
