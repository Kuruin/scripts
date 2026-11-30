import React from "react";
import { Audio } from "@remotion/media";
import { AbsoluteFill, Easing, interpolate, Sequence, useCurrentFrame, useVideoConfig } from "remotion";
import { CursorTrack } from "../components/snap-cn/cursor-track";
import { ease, fontFamily, LIST } from "../theme";
import { Icon, LogoMark } from "../ui";
import { BRAND, L, LDock, LKey, LPill, LRow, LWindow } from "./ui";

/* A follow-along install walkthrough: six steps, each a recreation of the real
   screen, with a persistent "Step n of 6" header so viewers can pause and copy. */

const CLICK = "https://remotion.media/mouse-click.wav";
const KEY = "https://remotion.media/switch.wav";
const W = 1280;
const H = 720;
const nx = (x: number) => x / W;
const ny = (y: number) => y / H;

// Window frame used by every step (browser and file manager share the geometry).
const WIN = { left: 140, top: 128, width: 1000, height: 560 };
const TAB_H = 36;
const BAR_H = 42;
const CONTENT_TOP = WIN.top + TAB_H + BAR_H;

const Click: React.FC<{ at: number; sound?: string }> = ({ at, sound = CLICK }) => {
  const { fps } = useVideoConfig();
  return (
    <Sequence from={at} durationInFrames={fps} layout="none">
      <Audio src={sound} volume={0.45} />
    </Sequence>
  );
};

/* ---------- step header ---------- */
const StepHeader: React.FC<{ n: number; title: string; tip?: string }> = ({ n, title, tip }) => {
  const frame = useCurrentFrame();
  const t = ease(frame, [0, 14], [0, 1]);
  return (
    <div style={{ position: "absolute", left: WIN.left, right: W - WIN.left - WIN.width, top: 34, display: "flex", alignItems: "center", gap: 16, fontFamily, opacity: t, translate: `0px ${(1 - t) * 10}px` }}>
      <span style={{ fontSize: 17, fontWeight: 700, color: BRAND.accent, background: BRAND.accentSoft, padding: "7px 12px", borderRadius: 999, whiteSpace: "nowrap" }}>Step {n} of 6</span>
      <span style={{ fontSize: 30, fontWeight: 700, color: BRAND.ink, whiteSpace: "nowrap" }}>{title}</span>
      {tip ? (
        <span style={{ marginLeft: "auto", fontSize: 16, color: L.text2, whiteSpace: "nowrap", opacity: ease(frame, [18, 30], [0, 1]) }}>{tip}</span>
      ) : null}
    </div>
  );
};

/* ---------- a Chrome-like browser window ---------- */
const Browser: React.FC<{ url: string; typed?: number; tab: string; tabIcon?: React.ReactNode; children?: React.ReactNode; overlay?: React.ReactNode }> = ({
  url,
  typed,
  tab,
  tabIcon,
  children,
  overlay,
}) => {
  const frame = useCurrentFrame();
  const shown = typed === undefined ? url : url.slice(0, typed);
  const caret = typed !== undefined && typed < url.length + 1 && Math.floor(frame / 15) % 2 === 0;
  return (
    <div style={{ position: "absolute", left: WIN.left, top: WIN.top, width: WIN.width, height: WIN.height, borderRadius: 12, overflow: "hidden", background: L.bg, border: `1px solid ${L.border}`, boxShadow: L.shadow, fontFamily, color: L.text }}>
      <div style={{ height: TAB_H, background: "#e9ecf1", display: "flex", alignItems: "flex-end", padding: "0 10px", gap: 8 }}>
        <div style={{ display: "flex", gap: 6, alignSelf: "center", marginRight: 6 }}>
          {["#ff5f57", "#febc2e", "#28c840"].map((c) => (
            <div key={c} style={{ width: 10, height: 10, borderRadius: "50%", background: c }} />
          ))}
        </div>
        <div style={{ height: 28, minWidth: 210, padding: "0 12px", background: L.bg, borderRadius: "9px 9px 0 0", display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: L.text }}>
          {tabIcon ?? <div style={{ width: 14, height: 14, borderRadius: 3, background: L.text3 }} />}
          {tab}
        </div>
      </div>
      <div style={{ height: BAR_H, display: "flex", alignItems: "center", gap: 10, padding: "0 12px", borderBottom: `1px solid ${L.border}` }}>
        {["‹", "›", "↻"].map((g) => (
          <span key={g} style={{ width: 20, textAlign: "center", fontSize: 17, color: L.text2 }}>{g}</span>
        ))}
        <div style={{ flex: 1, height: 28, borderRadius: 14, background: L.bg2, display: "flex", alignItems: "center", padding: "0 14px", fontSize: 15, color: L.text }}>
          {shown}
          {caret ? <span style={{ width: 1.5, height: 17, background: L.text, marginLeft: 1 }} /> : null}
        </div>
        <div style={{ width: 22, height: 22, borderRadius: 5, display: "flex", alignItems: "center", justifyContent: "center", color: L.text2 }}>
          <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
            <path d="M12 4v10m0 0-4-4m4 4 4-4M5 20h14" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, top: TAB_H + BAR_H, bottom: 0, overflow: "hidden" }}>{children}</div>
      {overlay}
    </div>
  );
};

const ZipIcon: React.FC<{ size?: number }> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <path d="M6 2h9l5 5v15H6z" fill="#fff" stroke="#8a90a0" strokeWidth={1.4} />
    <path d="M10 4h2v2h-2zm2 2h2v2h-2zm-2 2h2v2h-2zm2 2h2v2h-2zm-2 2h2v3h-2z" fill="#8a90a0" />
  </svg>
);
const FolderIcon: React.FC<{ size?: number }> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24">
    <path d="M2 6a2 2 0 0 1 2-2h5l2 2h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z" fill="#f2c94c" />
    <path d="M2 9h20v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z" fill="#f6d365" />
  </svg>
);
const Toggle: React.FC<{ on: boolean; scale?: number }> = ({ on, scale = 1 }) => (
  <div style={{ width: 36 * scale, height: 20 * scale, borderRadius: 10 * scale, background: on ? "#1a73e8" : "#bdc1c6", position: "relative", flex: "0 0 auto" }}>
    <div style={{ position: "absolute", top: 2 * scale, left: on ? 18 * scale : 2 * scale, width: 16 * scale, height: 16 * scale, borderRadius: "50%", background: "#fff", boxShadow: "0 1px 2px rgba(0,0,0,.3)" }} />
  </div>
);

/* ---------- 1. Download from GitHub Releases ---------- */
const DownloadStep: React.FC = () => {
  const frame = useCurrentFrame();
  const clickAt = 46;
  const rowY = CONTENT_TOP + 196;
  const bubble = ease(frame, [clickAt + 6, clickAt + 18], [0, 1]);
  return (
    <AbsoluteFill>
      <StepHeader n={1} title="Download the latest release" tip="github.com/Kuruin/scripts/releases" />
      <CursorTrack path={[{ at: 0, x: nx(700), y: ny(640), duration: 6 }, { at: 10, x: nx(320), y: ny(rowY), duration: 30, click: true }, { at: 90, x: nx(560), y: ny(560), duration: 20 }]}>
        <Browser
          url="github.com/Kuruin/scripts/releases"
          tab="Releases · Kuruin/scripts"
          overlay={
            <div style={{ position: "absolute", right: 14, top: TAB_H + BAR_H + 6, width: 290, padding: "12px 14px", borderRadius: 10, background: L.bg, border: `1px solid ${L.border}`, boxShadow: L.shadow, display: "flex", alignItems: "center", gap: 10, opacity: bubble, translate: `0px ${(1 - bubble) * -8}px` }}>
              <ZipIcon size={26} />
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <span style={{ fontSize: 14, fontWeight: 600 }}>dockside-1.8.0.zip</span>
                <span style={{ fontSize: 12, color: L.up }}>Download complete</span>
              </div>
            </div>
          }
        >
          <div style={{ padding: "26px 44px", display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <span style={{ fontSize: 28, fontWeight: 700 }}>Dockside 1.8.0</span>
              <span style={{ fontSize: 13, fontWeight: 600, color: "#1a7f37", border: "1px solid #1a7f37", borderRadius: 999, padding: "2px 9px" }}>Latest</span>
            </div>
            <span style={{ fontSize: 15, color: L.text2 }}>Install: download dockside-1.8.0.zip, unzip it, then Load unpacked.</span>
            <span style={{ fontSize: 17, fontWeight: 700, marginTop: 14 }}>Assets</span>
            <div style={{ border: `1px solid ${L.border}`, borderRadius: 8, overflow: "hidden" }}>
              {[
                { name: "dockside-1.8.0.zip", size: "26 KB", hot: true },
                { name: "Source code (zip)", size: "" },
                { name: "Source code (tar.gz)", size: "" },
              ].map((a, i) => (
                <div key={a.name} style={{ height: 48, display: "flex", alignItems: "center", gap: 12, padding: "0 16px", borderTop: i ? `1px solid ${L.border}` : "none", background: a.hot && frame >= 28 && frame < clickAt + 30 ? L.bg2 : "transparent" }}>
                  <ZipIcon />
                  <span style={{ fontSize: 16, fontWeight: a.hot ? 700 : 500, color: a.hot ? "#0969da" : L.text, textDecoration: a.hot && frame >= 28 ? "underline" : "none" }}>{a.name}</span>
                  <span style={{ marginLeft: "auto", fontSize: 14, color: L.text2 }}>{a.size}</span>
                </div>
              ))}
            </div>
          </div>
        </Browser>
      </CursorTrack>
      <Click at={clickAt} />
    </AbsoluteFill>
  );
};

/* ---------- 2. Unzip ---------- */
const UnzipStep: React.FC = () => {
  const frame = useCurrentFrame();
  const rightAt = 34;
  const extractAt = 70;
  const zipY = WIN.top + 40 + 54 + 22;
  const menuOpen = frame >= rightAt && frame < extractAt + 2;
  const extractY = zipY + 14 + 34 + 17;
  const folderIn = ease(frame, [extractAt + 10, extractAt + 22], [0, 1]);
  return (
    <AbsoluteFill>
      <StepHeader n={2} title="Unzip it" tip="On a Mac, double-click the zip" />
      <CursorTrack
        path={[
          { at: 0, x: nx(640), y: ny(600), duration: 6 },
          { at: 8, x: nx(330), y: ny(zipY), duration: 24, click: true },
          { at: 48, x: nx(500), y: ny(extractY), duration: 18, click: true },
          { at: 104, x: nx(600), y: ny(560), duration: 20 },
        ]}
      >
        <div style={{ position: "absolute", left: WIN.left, top: WIN.top, width: WIN.width, height: WIN.height, borderRadius: 12, overflow: "hidden", background: L.bg, border: `1px solid ${L.border}`, boxShadow: L.shadow, fontFamily, color: L.text }}>
          <div style={{ height: 40, display: "flex", alignItems: "center", gap: 10, padding: "0 16px", background: "#f3f4f7", borderBottom: `1px solid ${L.border}`, fontSize: 14, fontWeight: 600 }}>
            <FolderIcon size={18} /> Downloads
          </div>
          <div style={{ display: "flex", height: "100%" }}>
            <div style={{ width: 190, borderRight: `1px solid ${L.border}`, padding: "14px 10px", display: "flex", flexDirection: "column", gap: 4, fontSize: 14, color: L.text2 }}>
              {["Desktop", "Documents", "Downloads", "Pictures"].map((f) => (
                <div key={f} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 8px", borderRadius: 6, background: f === "Downloads" ? L.bg2 : "transparent", color: f === "Downloads" ? L.text : L.text2, fontWeight: f === "Downloads" ? 600 : 400 }}>
                  <FolderIcon size={16} /> {f}
                </div>
              ))}
            </div>
            <div style={{ flex: 1, padding: "10px 14px" }}>
              <div style={{ height: 34, display: "flex", alignItems: "center", fontSize: 13, color: L.text2, borderBottom: `1px solid ${L.border}` }}>Name</div>
              <div style={{ height: 44, display: "flex", alignItems: "center", gap: 10, padding: "0 8px", fontSize: 15, borderRadius: 6, background: frame >= rightAt - 2 && frame < extractAt + 14 ? "#dbe7ff" : "transparent" }}>
                <ZipIcon /> dockside-1.8.0.zip
              </div>
              <div style={{ height: 44, display: "flex", alignItems: "center", gap: 10, padding: "0 8px", fontSize: 15, borderRadius: 6, opacity: folderIn, background: frame >= extractAt + 14 ? "#dbe7ff" : "transparent", fontWeight: 600 }}>
                <FolderIcon /> dockside-1.8.0
              </div>
            </div>
          </div>
          {menuOpen ? (
            <div style={{ position: "absolute", left: 330 - WIN.left + 6, top: zipY - WIN.top + 8, width: 200, background: L.bg, border: `1px solid ${L.border}`, borderRadius: 8, boxShadow: L.shadow, padding: 4, fontSize: 14 }}>
              {["Open", "Extract All…", "Open with", "Copy", "Delete"].map((m) => (
                <div key={m} style={{ height: 34, display: "flex", alignItems: "center", padding: "0 12px", borderRadius: 5, background: m === "Extract All…" && frame >= 60 ? L.bg2 : "transparent", fontWeight: m === "Extract All…" ? 700 : 400 }}>
                  {m}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </CursorTrack>
      <Click at={rightAt} />
      <Click at={extractAt} />
    </AbsoluteFill>
  );
};

/* ---------- 3. Open the extensions page ---------- */
const URL = "chrome://extensions";
const ExtensionsPage: React.FC<{ devOn: boolean; toolbar: number; card?: number; children?: React.ReactNode }> = ({ devOn, toolbar, card = 0, children }) => (
  <div style={{ position: "absolute", inset: 0, background: "#f8f9fb" }}>
    <div style={{ height: 56, display: "flex", alignItems: "center", gap: 14, padding: "0 22px", background: L.bg, borderBottom: `1px solid ${L.border}` }}>
      <span style={{ fontSize: 20, fontWeight: 600 }}>Extensions</span>
      <div style={{ marginLeft: 40, flex: 1, maxWidth: 380, height: 34, borderRadius: 17, background: L.bg2, display: "flex", alignItems: "center", gap: 8, padding: "0 14px", fontSize: 14, color: L.text3 }}>
        <Icon d="search" size={15} /> Search extensions
      </div>
      <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10, fontSize: 14, color: L.text }}>
        Developer mode <Toggle on={devOn} />
      </div>
    </div>
    <div style={{ height: 54 * toolbar, overflow: "hidden", background: L.bg, borderBottom: toolbar > 0 ? `1px solid ${L.border}` : "none" }}>
      <div style={{ height: 54, display: "flex", alignItems: "center", gap: 10, padding: "0 22px", opacity: toolbar }}>
        {["Load unpacked", "Pack extension", "Update"].map((b) => (
          <span key={b} style={{ fontSize: 14, fontWeight: 600, color: "#1a73e8", border: "1px solid #dadce0", borderRadius: 6, padding: "7px 14px" }}>{b}</span>
        ))}
      </div>
    </div>
    <div style={{ padding: 22 }}>
      {card > 0 ? (
        <div style={{ width: 400, borderRadius: 10, background: L.bg, border: `1px solid ${L.border}`, padding: "18px 20px", display: "flex", flexDirection: "column", gap: 10, opacity: card, translate: `0px ${(1 - card) * 14}px`, boxShadow: card > 0 ? "0 1px 2px rgba(19,23,34,.06)" : "none" }}>
          <div style={{ display: "flex", gap: 14 }}>
            <div style={{ width: 40, height: 40, borderRadius: 9, background: BRAND.accent, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <LogoMark size={30} />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
              <span style={{ fontSize: 16, fontWeight: 700 }}>
                Dockside <span style={{ fontWeight: 400, color: L.text2, fontSize: 14 }}>1.8.0</span>
              </span>
              <span style={{ fontSize: 13, color: L.text2, lineHeight: 1.35 }}>A bigger watchlist for TradingView. Docks beside the chart…</span>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 4 }}>
            {["Details", "Remove"].map((b) => (
              <span key={b} style={{ fontSize: 13, fontWeight: 600, color: "#1a73e8", border: "1px solid #dadce0", borderRadius: 6, padding: "5px 12px" }}>{b}</span>
            ))}
            <div style={{ marginLeft: "auto" }}>
              <Toggle on />
            </div>
          </div>
        </div>
      ) : (
        <span style={{ fontSize: 14, color: L.text3 }}>Your other extensions appear here.</span>
      )}
    </div>
    {children}
  </div>
);

const OpenPageStep: React.FC = () => {
  const frame = useCurrentFrame();
  const typed = Math.max(0, Math.min(URL.length, Math.floor((frame - 14) / 2)));
  const enterAt = 14 + URL.length * 2 + 8;
  const loaded = frame >= enterAt + 4;
  return (
    <AbsoluteFill>
      <StepHeader n={3} title="Open the extensions page" tip="Brave: brave://extensions · Edge: edge://extensions" />
      <Browser url={URL} typed={loaded ? undefined : typed} tab={loaded ? "Extensions" : "New Tab"}>
        {loaded ? <ExtensionsPage devOn={false} toolbar={0} /> : <div style={{ position: "absolute", inset: 0, background: L.bg }} />}
      </Browser>
      <Click at={enterAt} sound={KEY} />
    </AbsoluteFill>
  );
};

/* ---------- 4. Developer mode ---------- */
const toggleX = WIN.left + WIN.width - 22 - 18;
const toggleY = CONTENT_TOP + 28;
const DevModeStep: React.FC = () => {
  const frame = useCurrentFrame();
  const clickAt = 36;
  const on = frame >= clickAt;
  const toolbar = ease(frame, [clickAt + 2, clickAt + 16], [0, 1]);
  return (
    <AbsoluteFill>
      <StepHeader n={4} title="Turn on Developer mode" tip="Top right of the page" />
      <CursorTrack path={[{ at: 0, x: nx(700), y: ny(560), duration: 6 }, { at: 8, x: nx(toggleX), y: ny(toggleY), duration: 24, click: true }, { at: 66, x: nx(860), y: ny(420), duration: 18 }]}>
        <Browser url={URL} tab="Extensions">
          <ExtensionsPage devOn={on} toolbar={toolbar} />
        </Browser>
      </CursorTrack>
      <Click at={clickAt} />
    </AbsoluteFill>
  );
};

/* ---------- 5. Load unpacked ---------- */
const loadX = WIN.left + 22 + 60;
const loadY = CONTENT_TOP + 56 + 27;
const LoadStep: React.FC = () => {
  const frame = useCurrentFrame();
  const loadAt = 32;
  const pickAt = 72;
  const selectAt = 100;
  const dialog = frame >= loadAt + 4 && frame < selectAt + 4 ? ease(frame, [loadAt + 4, loadAt + 14], [0, 1]) : 0;
  const card = ease(frame, [selectAt + 8, selectAt + 22], [0, 1]);
  // Dialog geometry (frame coordinates).
  const D = { left: 360, top: 230, width: 560, height: 360 };
  const folderY = D.top + 52 + 44 * 2 + 22;
  const selectBtn = { x: D.left + D.width - 80, y: D.top + D.height - 30 };
  return (
    <AbsoluteFill>
      <StepHeader n={5} title="Click Load unpacked, pick the folder" tip="The folder with manifest.json inside" />
      <CursorTrack
        path={[
          { at: 0, x: nx(700), y: ny(500), duration: 6 },
          { at: 6, x: nx(loadX), y: ny(loadY), duration: 22, click: true },
          { at: 48, x: nx(D.left + 380), y: ny(folderY), duration: 20, click: true },
          { at: 78, x: nx(selectBtn.x), y: ny(selectBtn.y), duration: 18, click: true },
          { at: 128, x: nx(700), y: ny(620), duration: 18 },
        ]}
      >
        <Browser url={URL} tab="Extensions">
          <ExtensionsPage devOn toolbar={1} card={card} />
        </Browser>
        {dialog > 0 ? (
          <div style={{ position: "absolute", left: D.left, top: D.top, width: D.width, height: D.height, borderRadius: 10, background: L.bg, border: `1px solid ${L.border}`, boxShadow: "0 8px 30px rgba(19,23,34,.18)", fontFamily, color: L.text, opacity: dialog, scale: String(0.97 + dialog * 0.03) }}>
            <div style={{ height: 44, display: "flex", alignItems: "center", padding: "0 16px", fontSize: 15, fontWeight: 600, borderBottom: `1px solid ${L.border}` }}>Select the extension directory</div>
            <div style={{ padding: "8px 10px" }}>
              {["Desktop", "Documents", "Downloads › dockside-1.8.0", "Pictures"].map((f, i) => (
                <div key={f} style={{ height: 44, display: "flex", alignItems: "center", gap: 10, padding: "0 10px", borderRadius: 6, fontSize: 15, background: i === 2 && frame >= pickAt ? "#dbe7ff" : "transparent", fontWeight: i === 2 ? 600 : 400 }}>
                  <FolderIcon /> {f}
                </div>
              ))}
            </div>
            <div style={{ position: "absolute", right: 16, bottom: 14, display: "flex", gap: 10 }}>
              <span style={{ fontSize: 14, padding: "8px 16px", borderRadius: 6, border: `1px solid ${L.border}` }}>Cancel</span>
              <span style={{ fontSize: 14, fontWeight: 600, padding: "8px 16px", borderRadius: 6, background: "#1a73e8", color: "#fff" }}>Select Folder</span>
            </div>
          </div>
        ) : null}
      </CursorTrack>
      <Click at={loadAt} />
      <Click at={pickAt} />
      <Click at={selectAt} />
    </AbsoluteFill>
  );
};

/* ---------- 6. Use it on TradingView ---------- */
const UseStep: React.FC = () => {
  const frame = useCurrentFrame();
  const keysAt = 64;
  const pressed = frame >= keysAt && frame < keysAt + 8;
  const dockW = ease(frame, [keysAt + 2, keysAt + 16], [0, 230]);
  const pill = 1 - ease(frame, [keysAt, keysAt + 8], [0, 1]);
  const keysIn = ease(frame, [40, 52], [0, 1]);
  return (
    <AbsoluteFill>
      <StepHeader n={6} title="Open a chart, press Alt+W" tip="Or click its button in TradingView's toolbar" />
      <Browser url="tradingview.com/chart" tab="SSWL 518.50 ▲ +1.16%">
        <div style={{ position: "absolute", left: -1, top: -1 }}>
          <LWindow
            width={WIN.width + 2}
            height={WIN.height - TAB_H - BAR_H + 2}
            symbol="SSWL"
            price="518.50"
            pct={1.16}
            dockWidth={dockW}
            btnActive={dockW > 0}
            dock={
              <LDock s={1} width={230} height={WIN.height - TAB_H - BAR_H - 40}>
                {LIST.slice(0, 8).map((r, i) => (
                  <LRow key={r.t} sym={r} s={0.84} current={i === 1} />
                ))}
              </LDock>
            }
          >
            {pill > 0 ? (
              <div style={{ position: "absolute", right: 70, bottom: 30, opacity: pill }}>
                <LPill t="SSWL" n={2} total={10} s={1.3} />
              </div>
            ) : null}
          </LWindow>
        </div>
      </Browser>
      <div style={{ position: "absolute", left: 0, right: 0, top: WIN.top + WIN.height - 150, display: "flex", justifyContent: "center", alignItems: "center", gap: 10, opacity: keysIn * (1 - ease(frame, [keysAt + 34, keysAt + 46], [0, 1])) }}>
        <LKey label="Alt" down={pressed} size={74} />
        <span style={{ fontFamily, fontSize: 28, color: L.text2, fontWeight: 700 }}>+</span>
        <LKey label="W" down={pressed} size={74} />
      </div>
      <Click at={keysAt} sound={KEY} />
    </AbsoluteFill>
  );
};

/* ---------- the walkthrough ---------- */
// Step lengths, chosen so each action can be followed (and paused on).
export const INSTALL_FRAMES = 120 + 130 + 100 + 90 + 150 + 140;   // 730

export const InstallWalkthrough: React.FC = () => {
  const frame = useCurrentFrame();
  // A thin progress bar along the bottom, so viewers can see how far along they are.
  const progress = interpolate(frame, [0, INSTALL_FRAMES], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.linear });
  return (
    <AbsoluteFill>
      <Sequence name="1 Download" durationInFrames={120}>
        <DownloadStep />
      </Sequence>
      <Sequence name="2 Unzip" from={120} durationInFrames={130}>
        <UnzipStep />
      </Sequence>
      <Sequence name="3 Extensions page" from={250} durationInFrames={100}>
        <OpenPageStep />
      </Sequence>
      <Sequence name="4 Developer mode" from={350} durationInFrames={90}>
        <DevModeStep />
      </Sequence>
      <Sequence name="5 Load unpacked" from={440} durationInFrames={150}>
        <LoadStep />
      </Sequence>
      <Sequence name="6 Use it" from={590} durationInFrames={140}>
        <UseStep />
      </Sequence>
      <div style={{ position: "absolute", left: WIN.left, width: WIN.width, top: WIN.top + WIN.height + 14, height: 3, borderRadius: 2, background: "rgba(16,25,27,.08)" }}>
        <div style={{ width: `${progress * 100}%`, height: "100%", borderRadius: 2, background: BRAND.accent }} />
      </div>
    </AbsoluteFill>
  );
};
