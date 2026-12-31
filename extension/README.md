# Jobify for Chrome and Edge

Enable developer mode under Extensions, choose **Load unpacked**, and select this directory. Keep the signed-in Jobify tab open at http://localhost:3000 in the same window, using the API on port 5000. Reload Jobify if your session expires.

On an HTTPS job page open the popup, choose **Connect to localhost**, and approve the optional local permission. The extension uses the existing Jobify tab and session. It does not store profiles or tokens. Disconnect revokes the optional permission and closes the popup. Signing out of Jobify is separate.

- Copy skills or answers on any site. Sensitive answers require confirmation.
- Review each proposed mapping and check only values you wish to share. Only visible, empty fields in the main document are supported. Use copy and paste for custom controls, iframes and unrecognized fields.
- When a visible resume input is detected, select a version and explicitly confirm attachment. The website may upload immediately. Verify the file and submit manually.
- Check the extracted company, role and job URL before saving. Query strings and fragments are omitted for privacy. Restore a public job identifier manually if required. After submitting externally choose the exact resume version and **Record submission**. The same saved URL can be moved to Applied.

Run offline checks with `node --test extension/assistant.test.mjs` from the repository root.
