export const PAUSE_REASONS: Record<string, { message: string; fix?: { label: string; href: string } }> = {
  user_paused: { message: "You paused all sending." },
  gmail_disconnected: { message: "FAIHR lost access to your Gmail, so sending is paused.", fix: { label: "Reconnect Gmail", href: "/api/gmail/connect" } },
  high_bounce_rate: { message: "Too many emails bounced this week, so sending paused to protect your inbox. It's safe to resume once a few days have passed." },
};
