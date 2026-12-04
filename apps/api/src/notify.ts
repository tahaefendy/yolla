export interface Notifier {
  mail(to: string, subject: string, text: string): Promise<void>;
  push(tokens: string[], title: string, body: string): Promise<void>;
}

export const consoleNotifier: Notifier = {
  mail: async (to, subject, text) => console.log(`[geliştirme e-posta] ${to} · ${subject}\n${text}`),
  push: async (tokens, title, body) => console.log(`[geliştirme bildirim] ${tokens.length} cihaz · ${title}: ${body}`),
};

export async function smtpMail(url: string, from: string): Promise<Notifier['mail']> {
  const { default: nodemailer } = await import('nodemailer');
  const transport = nodemailer.createTransport(url);
  return async (to, subject, text) => void (await transport.sendMail({ from, to, subject, text }));
}

export const isExpoToken = (s: string) => /^Expo(nent)?PushToken\[[\w-]{1,128}\]$/.test(s);

export async function expoPush(tokens: string[], title: string, body: string, fetchImpl: typeof fetch = fetch) {
  if (tokens.length === 0) return;
  const res = await fetchImpl('https://exp.host/--/api/v2/push/send', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(tokens.map((to) => ({ to, title, body }))),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Expo push yanıtı: ${res.status}`);
}
