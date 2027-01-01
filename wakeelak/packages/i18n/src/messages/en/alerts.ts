/** The email sent when a conversation needs a person, and its setting. */
export const alerts = {
  "alert.title": "Alerts when a customer needs a person",
  "alert.body": "We email you as soon as a conversation is handed to your team, at most once every five minutes. The email holds no customer details.",
  "alert.who": "Who gets the alert",
  "alert.off": "No one",
  "alert.managers": "The owner and admins",
  "alert.team": "The whole team",
  "alert.noMail": "Email isn't set up on this server (SMTP_URL), so no alerts can be sent.",
  "alert.mailSubject": "{business}: a customer needs a person",
  "alert.mailBody": "one:{count} conversation is waiting for your team.|other:{count} conversations are waiting for your team.",
  "alert.mailButton": "Open conversations",
} as const;
