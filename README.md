# RemindMe - document based reminder system
This program provides the ability to upload a document, and set a reminder based on that document. The difference of this program, from a regular task management/reminder application is, that the workflow is based on uploading a document, and creating a reminder to remind about that document. It is especially useful for executives and managers that may regularly need to follow up on letters and memos. 

## Features
The application has the ability to provide push notifications on mobile devices (in background - tested on android with chrome) and on desktop devices (when open). It can be installed as a PWA on any device, which makes it easily reachable whenever needed. The app's theme is automatically switched based on the device theme, and no manual toggle is provided for simplicity. Uploading a document was later made optional, under the logic that users, in some occurrences may need to create reminders for documents they do not have on device right now, but will upload later. 

When signed in, selecting a document automatically generates a factual title and short notes with Gemini. The summary runs through the `generate-document-summary` Supabase Edge Function, so the Gemini API key is not exposed in the browser. Files up to 4 MB are supported; users can still enter or edit the fields manually.

To configure the summary function, set the `GEMINI_API_KEY` Supabase secret and deploy the function:

```sh
supabase secrets set GEMINI_API_KEY=your-gemini-api-key
supabase functions deploy generate-document-summary
```

## Limitations
The application is not intended to be used as a file management system, as it permenently deletes documents related to completed reminders after 30 days. Only one file per reminder is supported, as the system intends to remind about a document, not to add files to a reminder.
