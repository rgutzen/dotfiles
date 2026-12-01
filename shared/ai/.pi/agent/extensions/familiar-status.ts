// familiar-status — status-bar segments: profile·mode, MCP count, waiting asks,
// child sessions. Text and symbols only, no emoji.
//
//   private·personal   MCP: 1 enabled   ? 1 waiting   ↳ 2 child
//
// MCP: the adapter's own footer is switched off (`settings.mcpFooterStatus: "off"`
// in mcp.json); this reads its published status snapshot instead.
// Waiting: asks relayed to the phone (familiar:phone-ask, emitted by familiar-remote —
//   the common case, since the user is away), terminal permission prompts
//   (permissions:ui_prompt → :decision) and ask_user.
//   familiar-guard's confirm (familiar:guard-ask).
// Child: descendant processes of this pi running pi / pi-agent, plus
//   subagents:child:* events.
import { readdirSync, readFileSync } from "node:fs";

type Pi = any;

const MCP_EVENT = "pi-mcp-adapter/status/v1";

function descendants(root: number): string[] {
  const kids = new Map<number, number[]>();
  const cmd = new Map<number, string>();
  for (const d of readdirSync("/proc")) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const stat = readFileSync(`/proc/${d}/stat`, "utf8");
      const ppid = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
      const pid = Number(d);
      (kids.get(ppid) ?? kids.set(ppid, []).get(ppid)!).push(pid);
      cmd.set(pid, readFileSync(`/proc/${d}/cmdline`, "utf8").replace(/\0/g, " "));
    } catch { /* process gone */ }
  }
  const out: string[] = [];
  const stack = [...(kids.get(root) ?? [])];
  while (stack.length) {
    const p = stack.pop()!;
    out.push(`${p}\t${cmd.get(p) ?? ""}`);
    stack.push(...(kids.get(p) ?? []));
  }
  return out;
}

const CHILD = /(^|[\s/])pi-agent(\s|$)|(^|[\s/])pi\s+(-p|--print|--mode)\b/;

export default function (pi: Pi): void {
  let ctxNow: any;
  let mcp: { enabled: number; connected: number } | undefined;
  const prompts = new Set<string>();
  let asking = 0;
  const guard = new Set<string>();   // open familiar-guard confirms
  const phone = new Set<string>();   // asks open on the phone (familiar-remote)
  const subagents = new Set<string>();
  let procChildren = 0;
  let timer: NodeJS.Timeout | undefined;
  let last = "";

  const profile = process.env.FAMILIAR_PROFILE;
  const mode = process.env.FAMILIAR_MODE;

  function render() {
    try {
      if (!ctxNow?.hasUI) return;
      const th = ctxNow.ui.theme;
      const parts: string[] = [];
      if (profile || mode) parts.push([profile, mode].filter(Boolean).join("·"));
      if (mcp) parts.push(`MCP: ${mcp.enabled} enabled`);
      // One ask can be both a terminal dialog and a phone ask (ask_user races them): take the max.
      const waiting = Math.max(prompts.size + asking + guard.size, phone.size);
      if (waiting > 0) parts.push(th.fg("warning", `? ${waiting} waiting${phone.size ? " (phone)" : ""}`));
      const kids = Math.max(procChildren, subagents.size);
      if (kids > 0) parts.push(th.fg("accent", `↳ ${kids} child`));
      const text = parts.join("  ");
      if (text === last) return;
      last = text;
      ctxNow.ui.setStatus("familiar", text || undefined);
    } catch { /* a replaced session */ }
  }

  pi.events.on(MCP_EVENT, (s: any) => {
    const servers = s?.servers ?? [];
    const enabled = servers.length - (s?.disabledCount ?? 0);
    mcp = servers.length ? { enabled, connected: s.connectedCount ?? 0 } : undefined;
    render();
  });
  pi.events.on("permissions:ui_prompt", (e: any) => { prompts.add(e.requestId); render(); });
  pi.events.on("permissions:decision", (e: any) => { prompts.delete(e.requestId); render(); });
  pi.events.on("familiar:guard-ask", (e: any) => {
    if (e?.active) guard.add(e.id); else guard.delete(e?.id);
    render();
  });
  pi.events.on("familiar:phone-ask", (e: any) => {
    if (e?.active) phone.add(e.id); else phone.delete(e?.id);
    render();
  });
  pi.events.on("subagents:child:session-created", (e: any) => { subagents.add(e.sessionId); render(); });
  pi.events.on("subagents:child:disposed", (e: any) => { subagents.delete(e.sessionId); render(); });
  pi.on("tool_execution_start", (e: any) => { if (e?.toolName === "ask_user") { asking++; render(); } });
  pi.on("tool_execution_end", (e: any) => { if (e?.toolName === "ask_user") { asking = Math.max(0, asking - 1); render(); } });
  pi.on("agent_settled", () => { prompts.clear(); asking = 0; guard.clear(); phone.clear(); render(); });

  pi.on("session_start", (_e: any, ctx: any) => {
    ctxNow = ctx;
    last = "";
    render();
    clearInterval(timer);
    timer = setInterval(() => {
      try {
        procChildren = descendants(process.pid).filter((l) => CHILD.test(l.split("\t")[1])).length;
      } catch { procChildren = 0; }
      render();
    }, 2000);
    timer.unref();
  });
  pi.on("session_shutdown", () => clearInterval(timer));
}
