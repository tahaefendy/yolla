import { useState } from 'react';
import { Linking, View } from 'react-native';
import { api, WEB_URL, type Session } from './api';
import { Button, Card, Input, styles, T, useAction } from './ui';

type Mode = 'login' | 'forgot' | 'reset';

export default function AuthScreen({ onSignedIn }: { onSignedIn: (s: Session) => void }) {
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState('');
  const { busy, error, run } = useAction();

  const go = (next: Mode) => {
    setCode('');
    setMode(next);
  };
  const login = async () => onSignedIn(await api<Session>('/auth/login', { email, password }));

  const submit = () =>
    run(async () => {
      if (mode === 'login') return login();
      if (mode === 'forgot') {
        const res = await api<{ devCode?: string }>('/auth/forgot', { email });
        setDevCode(res.devCode ?? '');
        setPassword('');
        return go('reset');
      }
      await api('/auth/reset', { email, password, code });
      await login();
    });

  const titles: Record<Mode, [string, string]> = {
    login: ['Giriş', 'Giriş yap'],
    forgot: ['Parola sıfırlama', 'Kod gönder'],
    reset: ['Yeni parola', 'Parolayı değiştir'],
  };

  return (
    <View style={styles.gap}>
      <Card>
        <T title>{titles[mode][0]}</T>
        {mode !== 'reset' && (
          <Input label="E-posta" value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" />
        )}
        {mode === 'reset' && (
          <>
            <T>{email} adresine gönderilen 6 haneli kod:</T>
            {devCode ? <T muted>Geliştirme modu kodu: {devCode}</T> : null}
            <Input label="Kod" value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} />
          </>
        )}
        {mode !== 'forgot' && (
          <Input
            label={mode === 'login' ? 'Parola' : 'Parola (en az 10 karakter)'}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
          />
        )}
        <Button label={titles[mode][1]} disabled={busy} onPress={submit} />
        {error ? <T error>{error}</T> : null}
      </Card>
      {mode === 'login' ? (
        <>
          <T muted>Kayıt, kimlik doğrulaması gerektirdiği için web sitesinden yapılır.</T>
          <Button secondary label="Web sitesinde kayıt ol" onPress={() => run(() => Linking.openURL(`${WEB_URL}/giris?kayit=1`))} />
          <Button secondary label="Parolamı unuttum" onPress={() => go('forgot')} />
        </>
      ) : (
        <Button secondary label="Girişe dön" onPress={() => go('login')} />
      )}
    </View>
  );
}
