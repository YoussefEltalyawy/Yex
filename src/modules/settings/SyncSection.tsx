import { ArrowDataTransferVerticalIcon, CloudIcon, Copy01Icon, Key01Icon, QrCodeIcon, RefreshIcon, ShieldIcon, SmartPhone01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { useEffect, useState } from "react";
import { backend } from "@/lib/backend";
import { toast } from "@/lib/toast";
import type { SyncStatus } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Button, Card, Icon, type IconType, Input } from "@/ui/core";
import { Dialog, Segmented } from "@/ui/overlay";

function Section({ id, icon, title, desc, children }: { id: string; icon: IconType; title: string; desc?: string; children: React.ReactNode }) {
  return (
    <section id={`s-${id}`} className="anim-rise scroll-mt-6">
      <div className="mb-3 flex items-center gap-2">
        <Icon icon={icon} size={16} className="text-fg-3" />
        <h2 className="text-md font-semibold">{title}</h2>
      </div>
      {desc && <p className="-mt-1.5 mb-3 text-sm text-fg-3">{desc}</p>}
      <Card className="divide-y divide-stroke">{children}</Card>
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 px-4 py-3">
      <div className="min-w-0">
        <div className="text-base">{label}</div>
        {hint && <div className="mt-0.5 text-xs text-fg-3">{hint}</div>}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}

function CopyCmd({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2 rounded-lg bg-surface-2 px-3 py-2 shadow-[inset_0_0_0_1px_var(--color-stroke)]">
      <pre className="selectable min-w-0 flex-1 overflow-x-auto font-mono text-xs leading-relaxed text-fg-2">{code}</pre>
      <Button
        size="xs"
        variant="ghost"
        icon={copied ? Tick02Icon : Copy01Icon}
        onClick={() => {
          navigator.clipboard.writeText(code);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}

function statusBadge(s: SyncStatus | undefined) {
  if (!s) return { text: "…", cls: "bg-hover text-fg-3" };
  if (s.syncing) return { text: "Syncing…", cls: "bg-accent/15 text-accent" };
  if (!s.configured) return { text: "Not configured", cls: "bg-hover text-fg-3" };
  if (!s.enabled) return { text: "Off", cls: "bg-hover text-fg-3" };
  if (s.last_error) return { text: "Error", cls: "tint-rose tint-bg tint-text" };
  if (s.last_sync_at) return { text: "Synced", cls: "tint-mint tint-bg tint-text" };
  return { text: "Ready", cls: "bg-hover text-fg-3" };
}

function fmtTime(iso: string | null) {
  if (!iso) return "never";
  const d = new Date(iso);
  const diff = Date.now() - d.getTime();
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} min ago`;
  return d.toLocaleString("en", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export default function SyncSection() {
  const [status, setStatus] = useState<SyncStatus | undefined>();
  const [urlDraft, setUrlDraft] = useState("");
  const [testing, setTesting] = useState(false);
  const [pairingOpen, setPairingOpen] = useState(false);
  const [pairing, setPairing] = useState<{ qr_svg: string; payload_json: string; url: string } | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    backend().syncStatus().then((s) => {
      setStatus(s);
      setUrlDraft((d) => d || s.relay_url);
    });
    return backend().onSyncStatus((s) => setStatus(s));
  }, []);

  const refresh = () => backend().syncStatus().then(setStatus).catch(() => {});
  const badge = statusBadge(status);

  const saveUrl = async () => {
    try {
      const s = await backend().syncConfigure({ relay_url: urlDraft, enabled: status?.enabled ?? false });
      setStatus(s);
      toast("Relay URL saved", { tone: "success" });
    } catch (e) {
      toast(String(e), { tone: "danger" });
    }
  };

  const toggleEnabled = async (v: "on" | "off") => {
    try {
      const s = await backend().syncConfigure({ relay_url: status?.relay_url ?? urlDraft, enabled: v === "on" });
      setStatus(s);
    } catch (e) {
      toast(String(e), { tone: "danger" });
    }
  };

  const testRelay = async () => {
    setTesting(true);
    try {
      await backend().syncTestRelay(urlDraft.trim());
      toast("Relay reachable — health check passed", { tone: "success" });
    } catch (e) {
      toast(String(e), { tone: "danger" });
    } finally {
      setTesting(false);
    }
  };

  const generateKeys = async () => {
    try {
      await backend().syncGenerateKeys();
      refresh();
      toast("256-bit E2E key & relay token generated", { tone: "success" });
    } catch (e) {
      toast(String(e), { tone: "danger" });
    }
  };

  const rotateToken = async () => {
    try {
      await backend().syncGenerateKeys(true);
      refresh();
      toast("Token rotated — update YEX_SYNC_TOKEN on the Worker (step 3 below)", { tone: "default" });
    } catch (e) {
      toast(String(e), { tone: "danger" });
    }
  };

  const openPairing = async () => {
    try {
      const p = await backend().syncGetPairing();
      setPairing(p);
      setPairingOpen(true);
    } catch (e) {
      toast(String(e), { tone: "danger" });
    }
  };

  const syncNow = async () => {
    setBusy(true);
    try {
      const s = await backend().syncNow();
      setStatus(s);
    } catch (e) {
      toast(String(e), { tone: "danger" });
      refresh();
    } finally {
      setBusy(false);
    }
  };

  const resetCursor = async () => {
    try {
      const s = await backend().syncResetCursor();
      setStatus(s);
      toast("Full re-sync scheduled — everything will be re-uploaded", { tone: "default" });
    } catch (e) {
      toast(String(e), { tone: "danger" });
    }
  };

  const keysReady = !!(status?.has_token && status?.has_key);

  return (
    <Section id="sync" icon={SmartPhone01Icon} title="iPhone sync" desc="End-to-end encrypted sync to the YEX iPhone companion through your own $0 Cloudflare relay. The relay only ever sees encrypted blobs — it can't read your data.">
      <Row
        label="Sync"
        hint={
          status?.configured && status.enabled ? (
            <>
              Last synced {fmtTime(status.last_sync_at)}
              {status.pending_count > 0 && ` · ${status.pending_count} pending`}
              {status.last_error && <span className="block tint-rose tint-text">{status.last_error}</span>}
            </>
          ) : (
            "Off — your data stays only on this PC"
          )
        }
      >
        <span className={cn("rounded-md px-1.5 py-0.5 text-xs font-medium", badge.cls)}>{badge.text}</span>
        <Segmented<"on" | "off">
          value={status?.enabled ? "on" : "off"}
          onChange={toggleEnabled}
          options={[
            { value: "on", label: "On" },
            { value: "off", label: "Off" },
          ]}
        />
        <Button size="sm" variant="outline" icon={RefreshIcon} disabled={busy || status?.syncing || !status?.configured || !status?.enabled} onClick={syncNow}>
          {busy || status?.syncing ? "Syncing…" : "Sync now"}
        </Button>
      </Row>

      <Row label="Relay URL" hint="Your Cloudflare Worker's address — set it up once with the steps below">
        <Input className="w-64 font-mono text-xs" dir="ltr" placeholder="https://yex-sync.your-name.workers.dev" value={urlDraft} onChange={(e) => setUrlDraft(e.target.value)} />
        <Button size="sm" variant="outline" disabled={testing || !urlDraft.trim()} onClick={testRelay}>
          {testing ? "Testing…" : "Test"}
        </Button>
        <Button size="sm" variant="accent" disabled={!urlDraft.trim() || urlDraft.trim() === status?.relay_url} onClick={saveUrl}>
          Save
        </Button>
      </Row>

      <Row label="Encryption & pairing" hint={keysReady ? "256-bit E2E key & token ready" : "One tap — generated on this PC, never leaves it unencrypted"}>
        {!keysReady ? (
          <Button size="sm" variant="accent" icon={Key01Icon} onClick={generateKeys}>
            Generate keys
          </Button>
        ) : (
          <>
            <Button size="sm" variant="accent" icon={QrCodeIcon} onClick={openPairing}>
              Pair iPhone (QR)
            </Button>
            <Button size="sm" variant="ghost" onClick={rotateToken}>
              Rotate token
            </Button>
          </>
        )}
      </Row>

      <div className="px-4 py-3">
        <button className="flex items-center gap-2 text-sm font-medium text-accent" onClick={() => setSetupOpen((v) => !v)}>
          <Icon icon={CloudIcon} size={15} />
          Cloudflare Worker setup ($0, no credit card) {setupOpen ? "— hide" : "— show"}
        </button>
        {setupOpen && (
          <div className="mt-3 space-y-2">
            <p className="text-xs text-fg-3">Run these once in a terminal — the Worker + D1 free tier is more than enough for one person:</p>
            <CopyCmd code="cd sync-relay && npx wrangler login && npx wrangler d1 create yex-sync-db" />
            <CopyCmd code="npx wrangler d1 execute yex-sync-db --remote --file=schema.sql" />
            <CopyCmd code="npx wrangler secret put YEX_SYNC_TOKEN" />
            {keysReady && (
              <div className="flex items-center gap-2 pl-1">
                <Button
                  size="xs"
                  variant="ghost"
                  icon={ShieldIcon}
                  onClick={async () => {
                    try {
                      const token = await backend().syncGetToken();
                      navigator.clipboard.writeText(token);
                      toast("Token copied — paste it into wrangler when prompted", { tone: "success" });
                    } catch (e) {
                      toast(String(e), { tone: "danger" });
                    }
                  }}
                >
                  Copy token for step 3
                </Button>
                <span className="text-xs text-fg-4">paste it when wrangler asks for the secret value</span>
              </div>
            )}
            <CopyCmd code="npx wrangler deploy" />
            <div className="flex items-center gap-2 pt-2">
              <Button size="sm" variant="ghost" icon={ArrowDataTransferVerticalIcon} onClick={resetCursor}>
                Force full re-sync
              </Button>
              <span className="text-xs text-fg-4">re-uploads everything — use after relay data loss</span>
            </div>
          </div>
        )}
      </div>

      <Dialog open={pairingOpen} onClose={() => setPairingOpen(false)} title="Pair iPhone">
        <div className="px-5 pb-5">
          <div className="mx-auto mt-2 w-fit rounded-xl bg-white p-4 shadow-card" dangerouslySetInnerHTML={{ __html: pairing?.qr_svg ?? "" }} />
          <p className="mt-3 text-center text-xs text-fg-3">
            Scan with the YEX iPhone app · <span className="selectable font-mono">{pairing?.url}</span>
          </p>
          <p className="mt-2 rounded-lg bg-surface-2 px-3 py-2 text-center text-xs text-fg-3">
            Keep private — this code contains your relay token and E2E encryption key.
          </p>
          <div className="mt-3 flex justify-center">
            <Button
              size="sm"
              variant="outline"
              icon={Copy01Icon}
              onClick={() => {
                if (pairing) {
                  navigator.clipboard.writeText(pairing.payload_json);
                  toast("Pairing JSON copied", { tone: "success" });
                }
              }}
            >
              Copy pairing JSON
            </Button>
          </div>
        </div>
      </Dialog>
    </Section>
  );
}
