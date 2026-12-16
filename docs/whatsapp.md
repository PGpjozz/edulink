# WhatsApp Business (Communication Centre)

Each school connects **its own** WhatsApp Business number through Meta's WhatsApp Cloud API.
BrightCampus has one Meta app; schools' numbers, tokens, templates, usage and consent are stored per school.
The app (in-app messages and announcements) stays the default and works fully without WhatsApp.

## 1. One-off setup (BrightCampus team)

1. At developers.facebook.com create a **Business** app and add the **WhatsApp** product.
2. Webhooks → WhatsApp Business Account:
   - Callback URL: `https://www.brightcampus.co.za/api/whatsapp/webhook`
   - Verify token: the value of `WHATSAPP_VERIFY_TOKEN`
   - Subscribe to the fields `messages` and `message_template_status_update`
3. For "Connect WhatsApp" (Embedded Signup): Facebook Login for Business → create a configuration
   for WhatsApp Embedded Signup, and add `www.brightcampus.co.za` to the allowed domains.
   Ask Meta for Advanced Access to `whatsapp_business_management` and `whatsapp_business_messaging`
   (Tech Provider onboarding) before real schools use it.
4. Add these environment variables in Vercel (Production), then redeploy:

| Variable | Required | What it is |
| --- | --- | --- |
| `META_APP_SECRET` | yes | App secret. Checks webhook signatures and exchanges sign-up codes. |
| `WHATSAPP_VERIFY_TOKEN` | yes | Any long random string, typed into the webhook settings above. |
| `WHATSAPP_TOKEN_KEY` | yes | 32 random bytes (base64 or hex). Encrypts each school's token. Generate with `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`. Changing it later means every school must reconnect. |
| `META_APP_ID` | for Embedded Signup | App id. |
| `META_ES_CONFIG_ID` | for Embedded Signup | Facebook Login for Business configuration id. |
| `WHATSAPP_GRAPH_VERSION` | no | Graph API version, default `v23.0`. |

Until the three required variables are set, the WhatsApp settings page says so and nothing is sent.

## 2. Each school (principal, admin or owner)

Communication → **WhatsApp**:

1. **Connect**: "Connect WhatsApp" (Embedded Signup), or paste the phone number ID, WhatsApp Business account ID
   and a permanent system-user token. The token is encrypted and never sent to a browser.
   A brand-new number must be registered once (enter a 6-digit PIN).
2. **Templates**: "Add recommended templates" submits BrightCampus's templates to Meta for review.
   Set what each approved template is used for (new message alert, general, important, attendance, exams,
   performance, events, fees). Values are filled as: school name, heading, details.
3. **Consent**: WhatsApp only goes to parents who agreed. Parents switch it on under WhatsApp updates, or reply START;
   STOP switches it off. Schools can record consent collected on paper (it never overrides a parent's own "off").
4. **Limits**: set the monthly WhatsApp limit (0 switches sending off) and optional automatic alerts for absence and fees.

## How it works

- Staff choose **App**, **WhatsApp** or **Both** when writing to a parent, a group, or an announcement.
  WhatsApp reaches parents only; everyone else, and parents WhatsApp cannot reach, get it in the app.
- Free text is sent when the parent wrote in the last 24 hours; otherwise the approved template for that purpose is used.
- Sending is queued (`whatsapp_deliveries`), sent straight after the request, retried with backoff on rate limits
  and temporary faults, and finished by the daily `/api/cron/communications` job.
- Webhooks are verified with `X-Hub-Signature-256`, routed to a school by `phone_number_id`, and recorded in
  `whatsapp_webhook_events` so repeats are ignored. Delivery and read ticks update the message and the announcement statistics.
- A parent's reply arrives in their conversation with the staff member they are answering (or whoever last wrote to them,
  else a school leader). Replies from unknown numbers are listed on the settings page.
- Scheduled announcements are published by the first request after their time (the notification bell is checked often)
  and by the daily cron. On a Vercel Pro plan, the cron in `vercel.json` can run every 15 minutes (`*/15 * * * *`) instead.
