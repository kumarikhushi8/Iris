"use client";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { useIris } from "@/components/IrisProvider";
import type { Repo } from "@/lib/api";
import type { EngineState } from "@/lib/world/engine";
import { Iris } from "./Iris";
import { Distance, Flowers, Land } from "./Scenery";
import { Islands, LABEL, Paints, Sprite } from "./scenery-parts";

const STEPS = [
  { x: 220, label: "CI fails" },
  { x: 598, label: "Finds the cause" },
  { x: 872, label: "Tests the fix" },
  { x: 1176, label: "You decide" },
  { x: 1356, label: "Draft PR opens" },
];
const GEMS = ["patch", "install", "test"];
const WALKERS = ["#7FF0C8", "#9AD8FF", "#FFE28A"];
const HOUSES = [
  { x: -300, cap: "#F0609F" }, { x: -500, cap: "#9A66EE" }, { x: -110, cap: "#2FA6B8" },
];
/** Where new houses go up, so the page can celebrate in the right spot. */
export const housePosition = (index: number) => HOUSES[index % HOUSES.length].x;

export function World() {
  const { engine, live, waiting, drafts, repos, signedIn, night, setNight } = useIris();
  const state = useSyncExternalStore(engine.subscribe, engine.getState, engine.getState);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => engine.mount(root.current!), [engine]);

  const step = state.arriving ? 1 : live.step || (signedIn && waiting ? 4 : signedIn && drafts ? 5 : 0);
  const gateText = drafts ? `${drafts} draft PR${drafts > 1 ? "s" : ""} at the gate` : "main is protected";

  return (
    <div
      ref={root}
      className={`world ${night ? "midnight" : ""}`}
      onPointerDown={(e) => { if (e.target === e.currentTarget) engine.pressSky(e); }}
    >
      <button
        className="moon"
        onClick={() => { setNight(!night); engine.say(night ? "Back to dusk." : "Ooh, northern lights."); }}
        aria-label={night ? "Switch to dusk" : "Switch to midnight"}
      >
        <Moon />
      </button>

      <svg data-w="svg" viewBox="0 0 1440 900" preserveAspectRatio="none" aria-hidden="true">
        <Paints />
        <g data-w="far"><Distance /></g>
        <g data-w="isles" className="isles"><Islands gateText={gateText} storm={live.tone === "work"} /></g>
        <g data-w="world">
          <Land />
          <Book lines={state.demoLog} />
          <Bowl gems={state.gems} />
          <Gate waiting={signedIn ? waiting : 0} signedIn={signedIn} />
          <Houses repos={repos} />
          <Steps current={step} tone={live.tone} />
          <g data-w="broken" transform="translate(-9000 0)">
            {state.sprite === "bad" ? <Sprite color="#FF9FA8" face="hurt" /> : <Sprite color="#7FF0C8" patched />}
          </g>
          <BowlFront />
          <g data-w="fly" transform="translate(-9000 0)"><Sprite color="#7FF0C8" /></g>
          {WALKERS.map((color, i) => (
            <g key={color} data-w={`walker${i}`} transform="translate(-9000 0)"><Sprite color={color} /></g>
          ))}
          <Iris face={state.face} gear={state.gear} />
          <Flowers />
        </g>
      </svg>
      <canvas data-w="fx" aria-hidden="true" />

      <button
        data-w="grip"
        className="grip"
        aria-label="Tickle Iris"
        onPointerDown={(e) => { e.preventDefault(); engine.grabIris(e); }}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); engine.tickle(); } }}
      />
      {/* Playful chatter only; anything that matters is also in the page itself. */}
      <div data-w="bubble" className="bubble" aria-hidden="true" hidden={!state.bubble}>{state.bubble}</div>
    </div>
  );
}

function Moon() {
  return (
    <svg viewBox="-105 -105 210 210" width="210" height="210" aria-hidden="true">
      <circle r="200" fill="#FFF0C2" opacity=".07" />
      <circle r="150" fill="#FFF0C2" opacity=".1" />
      <circle r="112" fill="#FFF0C2" opacity=".14" />
      <circle r="78" fill="#FFF3CF" />
      <path d="M30-72A78 78 0 0 1 30 72A92 92 0 0 0 30-72Z" fill="#F3D6A8" />
      <g fill="#F6E0B0"><circle cx="-26" cy="-20" r="15" /><circle cx="8" cy="26" r="20" /><circle cx="-34" cy="32" r="8" /><circle cx="22" cy="-38" r="8" /></g>
      <path d="M-80 26C-150 62-128 78-20 40S146-54 74-32" fill="none" stroke="#FFC3DE" strokeWidth="9" strokeLinecap="round" />
    </svg>
  );
}

/** The log rises out of the book. Only demos show text: the API does not expose real log lines. */
function Book({ lines }: { lines: string[] | null }) {
  return (
    <g>
      <circle className="glow" cx="598" cy="690" r="150" fill="url(#glow-gold)" />
      <clipPath id="book-top"><rect x="500" y="440" width="200" height="262" /></clipPath>
      <g clipPath="url(#book-top)">
        <g data-w="paper" transform="translate(0 190)">
          <path d="M526 528q12-12 24 0t24 0 24 0 24 0 24 0 24 0V712H526z" fill="url(#paper)" />
          {lines ? (
            <g fontSize="12.5" fill="#2B1237" style={{ fontFamily: "var(--font-mono)" }}>
              {lines.map((line, i) => (
                <text key={i} x="540" y={556 + i * 22} fill={i === 1 ? "#A93C17" : i === 4 ? "#6B3FA0" : undefined}>{line}</text>
              ))}
            </g>
          ) : (
            <path d="M542 554h84M542 576h108M542 598h64M542 620h96M542 642h74" stroke="#C9A97A" strokeWidth="6" strokeLinecap="round" />
          )}
        </g>
      </g>
      <path d="M530 800C540 780 536 764 526 748H670C660 764 656 780 668 800Z" fill="#6E4A9E" />
      <path d="M490 690C530 672 570 680 598 702C626 680 666 672 706 690V762C666 746 626 752 598 774C570 752 530 746 490 762Z" fill="#7A35C9" />
      <path d="M500 684C534 670 572 678 598 698C624 678 662 670 696 684V750C662 738 624 744 598 764C572 744 534 738 500 750Z" fill="#FFF6E0" />
      <path d="M598 698V764" stroke="#D9BE93" strokeWidth="4" />
      <path d="M518 700q30-8 58 8M518 716q30-8 58 8M518 732q30-8 58 8M678 700q-30-8-58 8M678 716q-30-8-58 8M678 732q-30-8-58 8" stroke="#C9A97A" strokeWidth="4" strokeLinecap="round" fill="none" />
      <text x="598" y="792" textAnchor="middle" fontSize="16" fill="#fff" style={LABEL}>Failing log</text>
    </g>
  );
}

function Bowl({ gems }: { gems: EngineState["gems"] }) {
  return (
    <g>
      <circle className="glow" cx="872" cy="720" r="210" fill="url(#glow-gold)" />
      {GEMS.map((label, i) => {
        const color = gems[i] === 2 ? "#FFA48A" : "#9BF5E0";
        return (
          <g key={label} transform={`translate(${796 + i * 76} 730)`}>
            <g data-w={`gem${i}`} transform="translate(0 150)">
              <circle cy="-118" r="54" fill={color} opacity=".28" />
              <path d="M-35-118l13-24h44l13 24-13 24h-44z" fill={color} />
              <path d="M-35-118l13-24h44l-9 12h-26z" fill="#fff" opacity=".6" />
              <text y="-111" textAnchor="middle" fontSize="16" fill="#2B1237" style={LABEL}>{label}</text>
            </g>
          </g>
        );
      })}
      <path d="M738 756q36-52 86-34 44-34 96-6 54-10 88 40z" fill="url(#sand)" />
    </g>
  );
}

function BowlFront() {
  const rim = "M726 748L748 738 770 750 794 740 820 752 846 740 872 752 898 740 924 752 950 740 976 750 996 738 1018 748";
  return (
    <g>
      <path d="M742 744q62-18 130 0t132 0v36H742z" fill="#F7C565" />
      <path d={`${rim}C1016 800 960 814 872 814S728 800 726 748Z`} fill="url(#rock)" />
      <path d={`${rim}L1014 760H730Z`} fill="#D9C2FF" />
      <text x="872" y="792" textAnchor="middle" fontSize="18" fill="#fff" style={LABEL}>Sandbox</text>
    </g>
  );
}

function Gate({ waiting, signedIn }: { waiting: number; signedIn: boolean }) {
  return (
    <g>
      <rect x="1286" y="428" width="140" height="50" rx="16" fill="#fff" />
      <text x="1356" y="460" textAnchor="middle" fontSize="18" fill="#2B1237" style={LABEL}>
        {!signedIn ? "Your call" : waiting ? `${waiting} for you` : "All clear"}
      </text>
      {Array.from({ length: Math.min(waiting, 4) }, (_, i) => (
        <g key={i} transform={`translate(${1120 + i * 41} 722) scale(.72)`}>
          <g className="pop"><Sprite color="#7FF0C8" /></g>
        </g>
      ))}
    </g>
  );
}

function Houses({ repos }: { repos: Repo[] }) {
  return repos.slice(0, HOUSES.length).map((repo, i) => (
    <g key={repo.id} transform={`translate(${HOUSES[i].x} 748)`}>
      <g className="pop">
        <circle cy="-90" r="170" fill="url(#glow-gold)" opacity=".5" />
        <path d="M-62 8C-50-30-54-70-60-106H60C54-70 50-30 62 8Z" fill="url(#stem)" />
        <path d="M-104-100C-70-78 70-78 104-100Z" fill="#FFE3F1" />
        <path d="M-108-100C-112-178-56-214 0-214S112-178 108-100C70-84-70-84-108-100Z" fill={HOUSES[i].cap} />
        <g fill="#FFF6E8">
          <ellipse cx="-50" cy="-146" rx="16" ry="12" transform="rotate(-24 -50 -146)" />
          <ellipse cx="8" cy="-180" rx="19" ry="12" />
          <ellipse cx="58" cy="-138" rx="14" ry="12" transform="rotate(26 58 -138)" />
        </g>
        <path d="M-19 8v-46a19 19 0 0 1 38 0V8z" fill={repo.autonomyLevel === "draft_pr_eligible" ? "#7FF0E0" : "#6B3FA0"} />
        <circle cx="-38" cy="-56" r="12" fill="#FFE79A" stroke="#A66FC0" strokeWidth="4" />
        <circle cx="38" cy="-56" r="12" fill="#FFE79A" stroke="#A66FC0" strokeWidth="4" />
        <rect x="-86" y="16" width="172" height="32" rx="12" fill="#fff" />
        <text y="37" textAnchor="middle" fontSize="14" fill="#2B1237" style={{ fontFamily: "var(--font-mono)" }}>
          {shorten(repo.name.split("/").pop() ?? repo.name)}
        </text>
      </g>
    </g>
  ));
}

const shorten = (s: string) => (s.length > 18 ? `${s.slice(0, 17)}…` : s);

/** The path doubles as the pipeline: the lit step is where the current build is. */
function Steps({ current, tone }: { current: number; tone: string }) {
  const [first, last] = [STEPS[0].x, STEPS[STEPS.length - 1].x];
  const reached = current ? (STEPS[current - 1].x - first) / (last - first) : 0;
  return (
    <g>
      <path d={`M${first} 858H${last}`} stroke="#fff" strokeOpacity=".28" strokeWidth="7" strokeLinecap="round" />
      <rect
        x={first} y="854.5" width={last - first} height="7" rx="3.5" fill="#7FF0C8"
        style={{ transform: `scaleX(${reached})`, transformOrigin: `${first}px 0`, transition: "transform .9s" }}
      />
      {STEPS.map((s, i) => {
        const on = current === i + 1;
        const color = on ? (tone === "stuck" || tone === "calm" ? "#FF9FA8" : "#FFE079") : current > i + 1 ? "#7FF0C8" : "#C9BDEB";
        return (
          <g key={s.label} transform={`translate(${s.x} 858)`}>
            {on && <circle className="glow" r="24" fill={color} />}
            <circle r="15" fill={color} stroke="#163C5C" strokeWidth="4" />
            <text y="5.5" textAnchor="middle" fontSize="16" fill="#2B1237" style={LABEL}>{i + 1}</text>
            <text y="35" textAnchor="middle" fontSize="17" fill="#fff" style={LABEL}>{s.label}</text>
          </g>
        );
      })}
    </g>
  );
}
