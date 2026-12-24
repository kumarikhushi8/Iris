import type { ReactNode } from "react";

/** The drawn pieces the world is built from. All pure SVG, no state. */

export const LABEL = { fontFamily: "var(--font-sans)", fontWeight: 700 } as const;

/** Repeatable "random" numbers, so the server and the browser draw the same scene. */
export function seeded(seed: number) {
  let s = seed;
  return (lo: number, hi: number) => {
    s = (s * 16807) % 2147483647;
    return Math.round(lo + (s / 2147483647) * (hi - lo));
  };
}

function Fade({ id, stops, across }: { id: string; stops: [number, string, number?][]; across?: boolean }) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2={across ? 1 : 0} y2={across ? 0 : 1}>
      {stops.map(([offset, color, opacity = 1]) => (
        <stop key={offset} offset={offset} style={{ stopColor: color, stopOpacity: opacity }} />
      ))}
    </linearGradient>
  );
}

function Glow({ id, color, strength = 0.75 }: { id: string; color: string; strength?: number }) {
  return (
    <radialGradient id={id}>
      <stop offset="0" stopColor={color} stopOpacity={strength} />
      <stop offset=".45" stopColor={color} stopOpacity={strength * 0.32} />
      <stop offset="1" stopColor={color} stopOpacity="0" />
    </radialGradient>
  );
}

export function Paints() {
  return (
    <defs>
      <Fade id="rock" stops={[[0, "#A183DB"], [0.5, "#6A4BB0"], [1, "#3A2577"]]} />
      <Fade id="grass" stops={[[0, "#A6F7C4"], [1, "#34A894"]]} />
      <Fade id="stem" across stops={[[0, "#FFF4E0"], [0.6, "#F1D9E6"], [1, "#C3A0D6"]]} />
      <Fade id="cap-pink" stops={[[0, "#FFB3D1"], [0.6, "#F0609F"], [1, "#B8327F"]]} />
      <Fade id="cap-violet" stops={[[0, "#D9B8FF"], [0.6, "#9A66EE"], [1, "#6335BF"]]} />
      <Fade id="cap-teal" stops={[[0, "#B2FFF0"], [0.6, "#45C9C4"], [1, "#1E8099"]]} />
      <Fade id="water" stops={[[0, "#FFFFFF", 0.95], [0.5, "#B9E8FF", 0.75], [1, "#B9E8FF", 0]]} />
      <Fade id="crystal-violet" stops={[[0, "#FBF0FF"], [0.5, "#C49BFF"], [1, "#7D4BE0"]]} />
      <Fade id="crystal-teal" stops={[[0, "#F0FFFB"], [0.5, "#8BF0E0"], [1, "#2FA6B8"]]} />
      <Fade id="peaks" stops={[[0, "var(--peak)"], [1, "var(--mist)"]]} />
      <Fade id="foothills" stops={[[0, "var(--foothill)"], [1, "var(--mist)"]]} />
      <Fade id="hills" stops={[[0, "var(--hill-top)"], [1, "var(--hill-low)"]]} />
      <Fade id="ground" stops={[[0, "var(--ground-top)"], [0.35, "var(--ground-mid)"], [1, "var(--ground-low)"]]} />
      <Fade id="path" stops={[[0, "var(--path-top)"], [1, "var(--path-low)"]]} />
      <Fade id="castle" stops={[[0, "#E9CFFF"], [1, "#A47BDD"]]} />
      <Fade id="castle-far" stops={[[0, "var(--castle-top)"], [1, "var(--castle-low)"]]} />
      <Fade id="slide" stops={[[0, "#FFD98A"], [0.35, "#FF9CC0"], [0.7, "#B98CFF"], [1, "#7FE3F0"]]} />
      <Fade id="sand" stops={[[0, "#FFF0B0"], [1, "#F5B955"]]} />
      <Fade id="cloud" stops={[[0, "var(--cloud-top)"], [1, "var(--cloud-low)", 0]]} />
      <Fade id="paper" stops={[[0, "#FFF8E6"], [1, "#F3DDB6"]]} />
      <Glow id="glow-gold" color="#FFE79A" />
      <Glow id="glow-teal" color="#8FFFE6" />
      <Glow id="glow-pink" color="#FF9AD0" />
      <Glow id="glow-violet" color="#C9A0FF" />
      <Glow id="portal" color="#8FFFE6" strength={1} />
    </defs>
  );
}

export function At({ x, y, k = 1, children }: { x: number; y: number; k?: number; children: ReactNode }) {
  return <g transform={`translate(${x} ${y}) scale(${k})`}>{children}</g>;
}

const CAP = "M-108-122C-116-206-58-238 0-238S116-206 108-122C70-106-70-106-108-122Z";
const STEM = "M-24 6C-14-40-20-90-28-126H28C20-90 16-40 28 6Z";
type Cap = "pink" | "violet" | "teal";

export function Mushroom({ x, y, k, cap, delay }: { x: number; y: number; k: number; cap: Cap; delay: number }) {
  return (
    <At x={x} y={y} k={k}>
      <circle cy="-130" r="190" fill={`url(#glow-${cap})`} opacity=".5" />
      <g className="sway" style={{ animationDelay: `-${delay}s` }}>
        <path d={STEM} fill="url(#stem)" />
        <path d="M-104-122C-70-92 70-92 104-122Z" fill="#FFE3F1" />
        <path d="M-60-108l14 6M-24-104l6 7M24-104l-6 7M60-108l-14 6" stroke="#D89ABF" strokeWidth="4" strokeLinecap="round" />
        <path d={CAP} fill={`url(#cap-${cap})`} />
        <g fill="#FFF6E8">
          <ellipse cx="-52" cy="-170" rx="17" ry="13" transform="rotate(-24 -52 -170)" />
          <ellipse cx="8" cy="-200" rx="20" ry="13" />
          <ellipse cx="60" cy="-160" rx="15" ry="13" transform="rotate(26 60 -160)" />
          <ellipse cx="6" cy="-146" rx="11" ry="8" />
        </g>
      </g>
    </At>
  );
}

function SmallMushroom({ x, k, cap }: { x: number; k: number; cap: Cap }) {
  return (
    <At x={x} y={0} k={k}>
      <path d={STEM} fill="url(#stem)" />
      <path d={CAP} fill={`url(#cap-${cap})`} />
      <ellipse cx="-40" cy="-176" rx="17" ry="13" fill="#FFF6E8" />
      <ellipse cx="36" cy="-186" rx="17" ry="13" fill="#FFF6E8" />
    </At>
  );
}

function Tree({ x, light, dark }: { x: number; light: string; dark: string }) {
  return (
    <At x={x} y={0}>
      <path d="M-7 0q4-34 0-56h14q-4 24 2 56z" fill="#7A4A8C" />
      <circle cy="-84" r="38" fill={light} />
      <circle cx="-28" cy="-64" r="25" fill={light} />
      <circle cx="28" cy="-62" r="26" fill={dark} />
      <circle cx="-10" cy="-96" r="14" fill="#FFE0EE" opacity=".7" />
    </At>
  );
}

export function Crystals({ x, y, k, tint }: { x: number; y: number; k: number; tint: "violet" | "teal" }) {
  const fill = `url(#crystal-${tint})`;
  return (
    <At x={x} y={y} k={k}>
      <circle className="glow" cy="-36" r="110" fill={`url(#glow-${tint})`} />
      <path d="M-34 6L-52-52-38-74-16-56-8 6Z" fill={fill} />
      <path d="M10 6L22-44 42-60 54-38 40 6Z" fill={fill} />
      <path d="M-18 8L-22-86 2-116 24-84 18 8Z" fill={fill} />
      <path d="M2-116L4 8H18L24-84Z" fill="#3A1F7A" opacity=".18" />
      <path d="M-22-86L4-74 24-84" fill="none" stroke="#fff" strokeWidth="3" opacity=".7" />
    </At>
  );
}

const TOWERS = [[-66, 26, 86], [66, 26, 74], [-30, 24, 124], [34, 24, 112], [2, 34, 160]];

export function Castle({ far }: { far?: boolean }) {
  const wall = far ? "url(#castle-far)" : "url(#castle)";
  const roof = far ? "var(--castle-low)" : "#7B4FD0";
  return (
    <>
      {TOWERS.map(([x, w, h]) => (
        <g key={x} transform={`translate(${x} ${-h})`}>
          <rect x={-w / 2} width={w} height={h} fill={wall} />
          <rect x={-w / 2 - 4} y="-5" width={w + 8} height="9" rx="3" fill={roof} />
          <path d={`M${-w / 2 - 7}-4Q0-20 0 ${-w * 2.1}Q0-20 ${w / 2 + 7}-4Z`} fill={roof} />
          <path d={`M0 ${-w * 2.1 + 4}v-14l15 6-15 6`} fill="#FF9CC0" />
          <path d={`M-4 ${h * 0.38}v-9a4 4 0 0 1 8 0v9z`} fill="#FFE79A" />
        </g>
      ))}
      <path d={`M-82 2V-46${"h10v8h10v-8".repeat(8)}h4V2z`} fill={wall} />
      <path d="M-13 2v-22a13 13 0 0 1 26 0V2z" fill="#4A2C8F" />
    </>
  );
}

/** A ragged grass edge, `w` wide on each side of the centre. */
export function fringe(w: number, drop = 20) {
  let d = `M${-w} 0`;
  for (let x = -w, i = 0; x < w - 1; i++) {
    const step = Math.min(w - x, [34, 26, 40, 30][i % 4]);
    d += `q${step / 2} ${drop + [14, 30, 8, 22][i % 4]} ${step} 0`;
    x += step;
  }
  return `${d}C${w * 0.6}-34 ${-w * 0.6}-34 ${-w} 0Z`;
}

function Island({ x, y, k, delay, fall, children }: {
  x: number; y: number; k: number; delay: number; fall?: number; children: ReactNode;
}) {
  return (
    <At x={x} y={y} k={k}>
      <g className="bob" style={{ animationDelay: `-${delay}s` }}>
        <circle cy="40" r="300" fill="url(#glow-violet)" opacity=".35" />
        <path d="M-170 0C-158 44-124 52-104 104C-92 140-66 128-50 182C-38 226-12 244 2 300C18 246 36 230 50 172C66 128 92 134 108 88C122 48 158 44 170 0Z" fill="url(#rock)" />
        <path d="M2 300C18 246 36 230 50 172C66 128 92 134 108 88C122 48 158 44 170 0H64C80 50 28 74 34 126C18 160 4 210 2 300Z" fill="#2B1A66" opacity=".35" />
        <path d="M-104 60l-22-26M-60 120l-18-30M-20 70l-14-34" stroke="#C9AEF5" strokeWidth="5" strokeLinecap="round" opacity=".55" />
        {fall !== undefined && (
          <>
            <path d={`M${fall - 17}-6h34l8 330h-50z`} fill="url(#water)" />
            <path className="flow" d={`M${fall - 7} 0v264M${fall + 7} 6v231`} stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeDasharray="26 34" opacity=".75" />
          </>
        )}
        <path d={fringe(176)} fill="url(#grass)" />
        {children}
      </g>
    </At>
  );
}

const PINK = { light: "#FF9CC8", dark: "#E8639F" };
const LILAC = { light: "#B98CFF", dark: "#8A5CE0" };

function CastleSign({ text, width }: { text: string; width: number }) {
  return (
    <>
      <path d="M-60 24v-16M60 24v-16" stroke="#3A2577" strokeWidth="6" />
      <rect x={-width / 2} y="24" width={width} height="50" rx="16" fill="#fff" />
      <text y="57" textAnchor="middle" fontSize="27" fill="#2B1237" style={LABEL}>{text}</text>
    </>
  );
}

/** The castle is the repo's main branch. A storm sits over it while a build is broken. */
export function Islands({ gateText, storm }: { gateText: string; storm: boolean }) {
  return (
    <>
      <Island x={800} y={330} k={0.6} delay={1} fall={118}>
        <At x={8} y={-8} k={1.05}><Castle /></At>
        <Tree x={-128} {...PINK} />
        <CastleSign text="main is protected" width={250} />
      </Island>
      <Island x={1392} y={236} k={0.42} delay={4} fall={-120}>
        <Tree x={-60} light="#FFC27A" dark="#F08A5D" /><SmallMushroom x={70} k={0.5} cap="violet" />
      </Island>
      <Island x={-196} y={262} k={0.6} delay={2} fall={-20}>
        <Tree x={-90} {...PINK} /><SmallMushroom x={10} k={0.6} cap="teal" /><Tree x={110} {...LILAC} />
      </Island>
      <Island x={-700} y={240} k={0.45} delay={5}><SmallMushroom x={0} k={0.7} cap="pink" /></Island>
      <Island x={1900} y={250} k={0.62} delay={3} fall={120}>
        <At x={20} y={-8} k={0.9}><Castle /></At>
        <Tree x={-110} {...LILAC} />
        <CastleSign text={gateText} width={330} />
      </Island>
      <Island x={2230} y={330} k={0.42} delay={6}><SmallMushroom x={-40} k={0.6} cap="pink" /><Tree x={70} {...PINK} /></Island>
      <Island x={2520} y={206} k={0.42} delay={1.5} fall={90}><Tree x={0} light="#7FE3D0" dark="#3FB8AE" /></Island>
      <Island x={3110} y={300} k={0.5} delay={4.4} fall={-120}><At x={0} y={-8} k={0.9}><Castle /></At></Island>

      <g transform="translate(14 26)" style={{ opacity: storm ? 1 : 0, transition: "opacity 1.1s" }}>
        <path className="bolt" d="M812 142l-20 40h16l-10 36 34-48h-17l14-28z" fill="#FFE079" />
        <path className="flow" d="M716 140l-14 60M752 146l-14 66M860 146l-14 66M892 140l-14 60" stroke="#BFE0FF" strokeWidth="4" strokeLinecap="round" strokeDasharray="14 16" />
        <path d="M690 146C660 146 658 112 690 110C694 82 736 78 748 98C764 72 820 76 828 104C850 90 880 98 878 118C904 118 906 146 884 146Z" fill="#A79AE0" />
        <path d="M690 146C672 146 664 134 668 124C700 136 860 136 898 128C900 138 896 146 884 146Z" fill="#6D5CB8" />
      </g>
    </>
  );
}

export type SpriteFace = "happy" | "hurt";
const SPRITE = "M-26 4C-26-20-14-28 0-28S26-20 26 4C26 20 14 26 0 26S-26 20-26 4Z";

/** A build: a little seed that is healthy when CI passed and cracked when it failed. */
export function Sprite({ color, face = "happy", patched }: { color: string; face?: SpriteFace; patched?: boolean }) {
  if (face === "hurt") {
    return (
      <g transform="scale(1.15)">
        <path d={SPRITE} fill={color} />
        <g fill="none" stroke="#2B1237" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M0-26q-8-7-5-16M-5-40q-9 2-12 10 9 2 12-10" stroke="#A8794E" />
          <path d="M9-26l-6 9 8 5-4 8" strokeWidth="2.6" />
          <path d="M-15-6l7 5M-8-6l-7 5M7 0l7-5M14 0l-7-5" />
          <path d="M-7 14q7-8 14 0" />
        </g>
      </g>
    );
  }
  return (
    <>
      <circle r="50" fill="url(#glow-teal)" opacity=".8" />
      <path d="M0-26q-3-9 1-17" fill="none" stroke="#2F9E86" strokeWidth="4" strokeLinecap="round" />
      <path d="M1-41q3-15 21-13q-3 15-21 13zM1-41q-8-10-18-4q5 11 18 4z" fill="#7FF0B5" />
      <path d={SPRITE} fill={color} />
      <path d="M-17-12q5-9 15-10" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity=".75" />
      <ellipse cx="-9" cy="-2" rx="4.5" ry="5.5" fill="#2B1237" />
      <ellipse cx="9" cy="-2" rx="4.5" ry="5.5" fill="#2B1237" />
      <circle cx="-7.5" cy="-4" r="1.6" fill="#fff" />
      <circle cx="10.5" cy="-4" r="1.6" fill="#fff" />
      <path d="M-6 8q6 7 12 0" fill="none" stroke="#2B1237" strokeWidth="3.4" strokeLinecap="round" />
      <ellipse cx="-16" cy="6" rx="4.5" ry="3" fill="#FF9CC0" opacity=".8" />
      <ellipse cx="16" cy="6" rx="4.5" ry="3" fill="#FF9CC0" opacity=".8" />
      {patched && <rect x="-12" y="-5" width="24" height="10" rx="5" fill="#FFE0B0" transform="translate(13 -18) rotate(24)" />}
    </>
  );
}
