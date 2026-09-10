import { useMemo, useState } from "react";
import { trpc } from "@/lib/trpc";
import { useTheme } from "@/contexts/ThemeContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { AlertCircle, Check, ChevronRight, Clock3, FileText, Mail, Moon, Plus, RefreshCw, Send, ShieldCheck, Sun, Trash2, X } from "lucide-react";
import { toast } from "sonner";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type RecipientStats = { total: number; valid: number; invalid: number; duplicates: number; validEmails: string[] };

function parseRecipients(raw: string): RecipientStats {
  const tokens = raw.split(/[\n,]+/).map(item => item.trim().toLowerCase()).filter(Boolean);
  const unique = Array.from(new Set(tokens));
  const validEmails = unique.filter(email => EMAIL_PATTERN.test(email));
  return { total: tokens.length, valid: validEmails.length, invalid: unique.filter(email => !EMAIL_PATTERN.test(email)).length, duplicates: tokens.length - unique.length, validEmails };
}

function formatDate(date: string | Date) {
  return new Date(date).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function CampaignResults({ campaignId }: { campaignId: number | null }) {
  if (campaignId === null) {
    return <section className="panel results-panel"><div className="section-heading"><div><p className="eyebrow">RESULTS</p><h2>Recipient results</h2></div></div><div className="results-empty"><AlertCircle size={18} /><span>Choose a campaign from the history to inspect each recipient.</span></div></section>;
  }
  return <CampaignResultsLoaded campaignId={campaignId} />;
}

function CampaignResultsLoaded({ campaignId }: { campaignId: number }) {
  const selectedQuery = trpc.campaigns.get.useQuery({ id: campaignId });
  return <section className="panel results-panel"><div className="section-heading"><div><p className="eyebrow">RESULTS</p><h2>{selectedQuery.data ? selectedQuery.data.subject : "Loading results…"}</h2></div>{selectedQuery.data && <div className="result-summary"><span>{selectedQuery.data.total} total</span><span className="sent-text">{selectedQuery.data.sent} sent</span><span className="failed-text">{selectedQuery.data.failed} failed</span><span className="suppressed-text">{selectedQuery.data.suppressed} skipped</span></div>}</div>{selectedQuery.data ? <div className="results-table"><div className="table-head"><span>Email</span><span>Status</span><span>Error</span></div>{selectedQuery.data.recipients.map(recipient => <div className="table-row" key={recipient.id}><span className="email-cell">{recipient.email}</span><Badge className={`status-badge ${recipient.status}`}>{recipient.status}</Badge><span className="error-cell">{recipient.error || "—"}</span></div>)}</div> : <div className="results-empty"><AlertCircle size={18} /><span>Loading recipient results…</span></div>}</section>;
}

export default function Home() {
  const [recipientsRaw, setRecipientsRaw] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [testRecipient, setTestRecipient] = useState("");
  const [showPreview, setShowPreview] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [selectedCampaignId, setSelectedCampaignId] = useState<number | null>(null);
  const [suppressionEmail, setSuppressionEmail] = useState("");
  const [suppressionNote, setSuppressionNote] = useState("");
  const stats = useMemo(() => parseRecipients(recipientsRaw), [recipientsRaw]);
  const { theme, toggleTheme } = useTheme();
  const configQuery = trpc.campaigns.config.useQuery();
  const campaignsQuery = trpc.campaigns.list.useQuery();
  const suppressionsQuery = trpc.suppressions.list.useQuery();
  const utils = trpc.useUtils();

  const sendMutation = trpc.campaigns.send.useMutation({
    onSuccess: result => {
      toast.success(`Campaign finished: ${result.sent} sent, ${result.failed} failed, ${result.suppressed} skipped.`);
      setSelectedCampaignId(result.campaignId);
      void campaignsQuery.refetch();
    },
    onError: error => toast.error(error.message),
  });
  const testMutation = trpc.campaigns.sendTest.useMutation({
    onSuccess: () => toast.success("Test email sent."),
    onError: error => toast.error(error.message),
  });
  const addSuppressionMutation = trpc.suppressions.add.useMutation({
    onSuccess: () => { setSuppressionEmail(""); setSuppressionNote(""); void suppressionsQuery.refetch(); toast.success("Address added to suppression list."); },
    onError: error => toast.error(error.message),
  });
  const removeSuppressionMutation = trpc.suppressions.remove.useMutation({
    onSuccess: () => { void suppressionsQuery.refetch(); toast.success("Address removed."); },
    onError: error => toast.error(error.message),
  });

  const canSend = stats.valid > 0 && subject.trim().length > 0 && message.trim().length > 0 && !sendMutation.isPending;
  const handleSend = () => {
    if (!canSend) { toast.error("Add valid recipients, a subject, and a message first."); return; }
    setShowConfirm(true);
  };
  const confirmSend = () => {
    setShowConfirm(false);
    sendMutation.mutate({ recipients: stats.validEmails, subject, message });
  };
  const handleTest = () => {
    if (!EMAIL_PATTERN.test(testRecipient.trim())) { toast.error("Enter one valid test recipient email."); return; }
    if (!subject.trim() || !message.trim()) { toast.error("Add a subject and message before sending a test."); return; }
    testMutation.mutate({ to: testRecipient, subject, message });
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand"><span className="brand-mark"><Mail size={16} /></span><span>Personal Mailer</span></div>
        <div className="topbar-actions"><div className="topbar-note"><span className="status-dot" /> Private workspace <span className="slash">/</span> plain-text delivery</div><button className="theme-toggle" onClick={toggleTheme} aria-label="Toggle color mode">{theme === "dark" ? <Sun size={13} /> : <Moon size={13} />} {theme === "dark" ? "Light" : "Dark"}</button></div>
      </header>

      <main className="workspace">
        <section className="intro-row">
          <div><p className="eyebrow">COMPOSE</p><h1>Send a clear message.</h1><p className="intro-copy">A small, deliberate workspace for sending plain-text email to a list you control.</p></div>
          <div className="intro-meta"><div className="meta-label">TODAY</div><div className="meta-value">{new Date().toLocaleDateString(undefined, { month: "short", day: "numeric" })}</div></div>
        </section>

        <div className="workspace-grid">
          <section className="compose-card panel">
            <div className="section-heading"><div><p className="eyebrow">01 / RECIPIENTS</p><h2>Who should receive this?</h2></div><span className="section-icon"><Mail size={18} /></span></div>
            <Textarea value={recipientsRaw} onChange={event => setRecipientsRaw(event.target.value)} placeholder="name@example.com, another@example.com" className="recipient-box" />
            <div className="helper-row"><span>Paste one address per line or separate with commas.</span><span>{stats.total} entered</span></div>
            <div className="stat-grid">
              <div className="stat-cell"><span>Total</span><strong>{stats.total}</strong></div><div className="stat-cell good"><span>Valid</span><strong>{stats.valid}</strong></div><div className="stat-cell warn"><span>Invalid</span><strong>{stats.invalid}</strong></div><div className="stat-cell"><span>Duplicates</span><strong>{stats.duplicates}</strong></div>
            </div>

            <div className="section-heading form-heading"><div><p className="eyebrow">02 / SUBJECT</p><h2>Give it a subject.</h2></div></div>
            <Input value={subject} onChange={event => setSubject(event.target.value)} placeholder="A short, specific subject" />

            <div className="section-heading form-heading"><div><p className="eyebrow">03 / MESSAGE</p><h2>Write the plain text.</h2></div><span className="char-count">{message.length} characters</span></div>
            <Textarea value={message} onChange={event => setMessage(event.target.value)} placeholder="Write your message here..." className="message-box" />

            <div className="action-bar"><Button variant="outline" className="preview-btn" onClick={() => setShowPreview(true)} disabled={!subject.trim() && !message.trim()}><FileText size={16} /> Preview</Button><div className="send-actions"><Button variant="outline" onClick={handleTest} disabled={testMutation.isPending}><Send size={15} /> {testMutation.isPending ? "Sending…" : "Send test"}</Button><Button className="send-btn" onClick={handleSend} disabled={!canSend}><Send size={15} /> {sendMutation.isPending ? "Sending…" : "Send emails"}</Button></div></div>
            <div className="test-row"><span>Test recipient</span><Input value={testRecipient} onChange={event => setTestRecipient(event.target.value)} placeholder="you@example.com" /></div>
          </section>

          <aside className="side-column">
            <section className="panel side-panel"><div className="side-heading"><div><p className="eyebrow">DELIVERY</p><h3>Before you send</h3></div><ShieldCheck size={18} /></div><ul className="check-list"><li><span className="check"><Check size={13} /></span>Invalid addresses are excluded</li><li><span className="check"><Check size={13} /></span>Duplicates are removed</li><li><span className="check"><Check size={13} /></span>Suppressed addresses are skipped</li><li><span className="check"><Check size={13} /></span>Messages are sent one at a time</li></ul><div className="provider-note"><span className="provider-dot" /> Provider status is checked on send</div></section>
            <section className="panel side-panel history-panel"><div className="side-heading"><div><p className="eyebrow">CAMPAIGN HISTORY</p><h3>Recent sends</h3></div><button className="icon-button" onClick={() => void campaignsQuery.refetch()} title="Refresh"><RefreshCw size={15} /></button></div>{campaignsQuery.isLoading ? <div className="empty-state">Loading history…</div> : campaignsQuery.data?.length ? <div className="history-list">{campaignsQuery.data.map(campaign => <button className={`history-item ${selectedCampaignId === campaign.id ? "active" : ""}`} key={campaign.id} onClick={() => setSelectedCampaignId(campaign.id)}><div><strong>{campaign.subject}</strong><span>{formatDate(campaign.createdAt)} · {campaign.total} recipients</span></div><div className="history-result"><b>{campaign.sent}</b><span>sent</span><ChevronRight size={15} /></div></button>)}</div> : <div className="empty-state"><Clock3 size={18} /><span>No campaigns yet.</span></div>}</section>
          </aside>
        </div>

        <section className="lower-grid">
          <CampaignResults campaignId={selectedCampaignId} />

          <section className="panel suppression-panel"><div className="side-heading"><div><p className="eyebrow">SUPPRESSION LIST</p><h3>Do not send to these</h3></div><ShieldCheck size={18} /></div><div className="suppression-form"><Input value={suppressionEmail} onChange={event => setSuppressionEmail(event.target.value)} placeholder="email@example.com" /><Input value={suppressionNote} onChange={event => setSuppressionNote(event.target.value)} placeholder="Optional note" /><Button className="add-btn" onClick={() => addSuppressionMutation.mutate({ email: suppressionEmail, note: suppressionNote || undefined })} disabled={addSuppressionMutation.isPending}><Plus size={15} /> Add</Button></div><div className="suppression-list">{suppressionsQuery.data?.length ? suppressionsQuery.data.map(entry => <div className="suppression-item" key={entry.id}><div><strong>{entry.email}</strong><span>{entry.note || "No note"}</span></div><button className="icon-button danger" onClick={() => removeSuppressionMutation.mutate({ id: entry.id })} title="Remove"><Trash2 size={15} /></button></div>) : <div className="empty-state small">No suppressed addresses.</div>}</div></section>
        </section>
      </main>

      {showPreview && <div className="preview-overlay" role="dialog" aria-modal="true"><div className="preview-modal"><div className="preview-head"><div><p className="eyebrow">PREVIEW</p><h2>{subject || "Untitled message"}</h2></div><button className="icon-button" onClick={() => setShowPreview(false)} title="Close"><X size={18} /></button></div><div className="preview-to"><span>From</span><strong>{configQuery.data?.fromName ? `${configQuery.data.fromName} <${configQuery.data.from}>` : configQuery.data?.from || "Not configured"}</strong></div><div className="preview-to preview-subject"><span>Subject</span><strong>{subject || "Untitled message"}</strong></div><pre className="preview-body">{message || "Your message will appear here."}</pre><div className="preview-foot"><span>Plain text email</span><Button className="send-btn" onClick={() => { setShowPreview(false); handleSend(); }} disabled={!canSend}><Send size={15} /> Send emails</Button></div></div></div>}
      {showConfirm && <div className="preview-overlay" role="dialog" aria-modal="true"><div className="confirm-modal"><p className="eyebrow">FINAL CHECK</p><h2>You are about to send to {stats.valid} recipients.</h2><p>This will send the message through your configured provider. Suppressed addresses are skipped and each result is saved.</p><div className="confirm-actions"><Button variant="outline" onClick={() => setShowConfirm(false)}>Cancel</Button><Button className="send-btn" onClick={confirmSend}><Send size={15} /> Confirm send</Button></div></div></div>}
    </div>
  );
}
