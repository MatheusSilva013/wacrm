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
        </Card>
      )}
    </section>
  );
}
