'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useAuth } from '@/hooks/use-auth';
import { SettingsPanelHead } from './settings-panel-head';

interface EvolutionStatus {
  instance: string;
  state: string;
  linked: boolean;
}

/** WhatsApp settings when WHATSAPP_PROVIDER=evolution. */
export function EvolutionConfig() {
  const t = useTranslations('Settings.evolution');
  const { canEditSettings } = useAuth();
  const [status, setStatus] = useState<EvolutionStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const [linking, setLinking] = useState(false);
  const [pairing, setPairing] = useState<{ qr: string | null; code: string | null } | null>(null);
  const [pairingBusy, setPairingBusy] = useState(false);
  const [number, setNumber] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/whatsapp/evolution', { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      setStatus(await res.json());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // While not connected, re-check every 5 s so the page notices the scan.
  const connected = status?.state === 'open';
  useEffect(() => {
    if (connected || failed) return;
    const timer = setInterval(() => void load(), 5000);
    return () => clearInterval(timer);
  }, [connected, failed, load]);

  async function pair(withNumber: boolean) {
    setPairingBusy(true);
    try {
      const res = await fetch('/api/whatsapp/evolution/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(withNumber ? { number } : {}),
      });
      if (!res.ok) {
        toast.error(t(res.status === 400 ? 'invalidNumber' : 'pairFailed'));
        return;
      }
      const body = (await res.json()) as { qr: string | null; pairingCode: string | null };
      setPairing({
        qr: body.qr ? (body.qr.startsWith('data:') ? body.qr : `data:image/png;base64,${body.qr}`) : null,
        code: body.pairingCode,
      });
    } catch {
      toast.error(t('pairFailed'));
    } finally {
      setPairingBusy(false);
    }
  }

  async function link() {
    setLinking(true);
    try {
      const res = await fetch('/api/whatsapp/evolution', { method: 'POST' });
      if (res.ok) toast.success(t('linkedToast'));
      else toast.error(t(res.status === 409 ? 'linkConflict' : 'linkFailed'));
      await load();
    } catch {
      toast.error(t('linkFailed'));
    } finally {
      setLinking(false);
    }
  }

  const stateText =
    status?.state === 'open'
      ? t('stateOpen')
      : status?.state === 'unreachable'
        ? t('stateUnreachable')
        : t('stateClosed');

  return (
    <section className="animate-in fade-in-50 duration-200">
      <SettingsPanelHead title={t('title')} description={t('description')} />
      {failed ? (
        <p role="alert" className="text-sm text-muted-foreground">
          {t('loadFailed')}
        </p>
      ) : !status ? (
        <Loader2 className="size-6 animate-spin text-primary" />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>{status.instance}</CardTitle>
            <CardDescription>{stateText}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-muted-foreground">
              {status.linked ? t('linked') : t('notLinked')}
            </p>
            {!status.linked && (
              <Button onClick={link} disabled={linking || !canEditSettings}>
                {t('link')}
              </Button>
            )}
            <Button variant="outline" onClick={load}>
              {t('refresh')}
            </Button>
          </CardContent>
          {!connected && canEditSettings && (
            <CardContent className="flex flex-col gap-3 border-t pt-4">
              <p className="text-sm font-medium">{t('pairTitle')}</p>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" onClick={() => pair(false)} disabled={pairingBusy}>
                  {t('qrButton')}
                </Button>
                <input
                  type="tel"
                  inputMode="numeric"
                  value={number}
                  onChange={(e) => setNumber(e.target.value)}
                  placeholder={t('numberPlaceholder')}
                  aria-label={t('numberLabel')}
                  className="h-8 w-56 rounded-md border bg-background px-2 text-sm"
                />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => pair(true)}
                  disabled={pairingBusy || number.trim() === ''}
                >
                  {t('codeButton')}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">{t('numberHint')}</p>
              {pairing?.qr && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={pairing.qr} alt={t('qrAlt')} className="size-64 rounded border bg-white p-2" />
              )}
              {pairing?.code && (
                <p className="font-mono text-2xl tracking-widest">{pairing.code}</p>
              )}
              {pairing?.code && <p className="text-sm text-muted-foreground">{t('codeHint')}</p>}
            </CardContent>
          )}
        </Card>
      )}
    </section>
  );
}
