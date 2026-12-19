import type { SampleTask } from '../types.ts'

export const SAMPLE_TASKS: SampleTask[] = [
  { id: 'concurrency-bug', label: 'Fix a concurrency bug', text: 'Fix an intermittent race condition in the job queue. The root cause is unknown.' },
  { id: 'add-feature', label: 'Add an API endpoint', text: 'Implement a new API endpoint to export invoices as CSV.' },
  { id: 'checkout-design', label: 'Design a checkout flow', text: 'Design a mobile checkout flow with a clear visual hierarchy.' },
  { id: 'summarize-document', label: 'Summarize a long document', text: 'Summarize this 200-page report and compare its sources.' },
  { id: 'announcement', label: 'Write a product announcement', text: 'Write a blog post announcing our new release.' },
  { id: 'storage-decision', label: 'Choose a storage architecture', text: 'Propose an architecture for multi-region storage and explain the trade-offs.' },
  { id: 'bulk-rename', label: 'Rename a function everywhere', text: 'Rename getUser to fetchUser everywhere and fix the formatting.' },
  { id: 'vague-request', label: 'A vague request', text: 'Can you take a look at this for me?' },
]
