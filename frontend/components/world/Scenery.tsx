import { memo } from "react";
import { At, Castle, Crystals, fringe, LABEL, Mushroom, seeded } from "./scenery-parts";

/** Everything in the world that never changes. Memoised, so it is drawn once. */

const WEST = -2600;
const EAST = 5600;

function ridge(from: number, to: number, step: number, base: number, height: number, freq: number, sharp = false) {
  let d = `M${from} 960`;
  for (let x = from; x <= to; x += step) {
    const y = sharp
      ? base - Math.abs(Math.sin(x * freq)) * height - Math.abs(Math.sin(x * freq * 2.7 + 0.6)) * height * 0.35
      : base + Math.sin(x * freq) * height + Math.sin(x * freq * 2.3 + 1) * height * 0.4;
    d += `L${x} ${Math.round(y)}`;
  }
  return `${d}L${to} 960Z`;
}

const PEAKS = ridge(-900, 3600, 12, 640, 190, 0.0043, true);
const FOOTHILLS = ridge(-900, 3600, 24, 640, 26, 0.011);
const HILLS = ridge(WEST, EAST, 30, 672, 36, 0.0041);
const GROUND = ridge(WEST, EAST, 40, 760, 8, 0.006);

const PATH = (() => {
  let d = `M${WEST} 778`;
  for (let x = WEST; x <= EAST; x += 40) d += `L${x} ${Math.round(776 + Math.sin(x * 0.02) * 4)}`;
  for (let x = EAST; x >= WEST; x -= 40) d += `L${x} ${Math.round(836 + Math.sin(x * 0.017 + 1) * 5)}`;
  return `${d}Z`;
})();

const rand = seeded(7);
const STARS = Array.from({ length: 130 }, () => ({ x: rand(-700, 3300), y: rand(10, 430), r: rand(14, 26) / 10 }))
  // Keep them out from behind the headline.
  .filter((s) => !(s.x > 20 && s.x < 640 && s.y > 100));
const STONES = Array.from({ length: 110 }, (_, i) => ({ x: WEST + 40 + i * 74, y: rand(796, 826), r: rand(16, 34) }));
const FLOWERS = Array.from({ length: 36 }, (_, i) => ({
  x: -1500 + i * 170 + rand(-40, 40), y: rand(874, 898), h: rand(30, 54), kind: i % 4,
})).filter((f) => f.x < -60 || f.x > 1500); // the pipeline steps are drawn here on the home screen
const PETALS = [["#FFB3D6", "pink"], ["#FFE79A", "gold"], ["#9BF5E0", "teal"], ["#D9B8FF", "violet"]];
export const TUFTS = Array.from({ length: 44 }, (_, i) => ({ x: -1500 + i * 142 + ((i * 53) % 70), y: 846 + ((i * 37) % 40) }))
  .filter((t) => t.x < -30 || t.x > 1470);

const CLOUDS = [
  [-620, 610, 1.5, 3], [-180, 640, 1.7, 9], [260, 618, 1.5, 15], [700, 646, 1.8, 5], [1130, 612, 1.6, 20],
  [1560, 640, 1.7, 12], [2000, 615, 1.6, 2], [2440, 640, 1.8, 8], [2880, 620, 1.6, 16],
];

export const Distance = memo(function Distance() {
  return (
    <>
      <g className="twinkle" fill="#FFF6DA">
        {STARS.map((s, i) => <circle key={i} cx={s.x} cy={s.y} r={s.r} />)}
      </g>
      <g className="aurora" fill="none" strokeLinecap="round">
        {[190, 150, 110, 76, 46, 22].map((w) => (
          <g key={w}>
            <path d="M-800 230C-300 90 100 330 700 190S1700 90 2300 230 3000 130 3400 190" stroke="#7FFFD9" strokeWidth={w} opacity=".06" />
            <path d="M-800 300C-200 200 300 400 900 280S1900 200 2500 320 3100 230 3400 290" stroke="#B07CFF" strokeWidth={w * 0.8} opacity=".07" />
          </g>
        ))}
      </g>
      <path d={PEAKS} fill="url(#peaks)" />
      <At x={540} y={655} k={1.25}><Castle far /></At>
      <At x={-250} y={650} k={1.1}><Castle far /></At>
      <At x={1560} y={650} k={1.2}><Castle far /></At>
      <path d={FOOTHILLS} fill="url(#foothills)" />
      {CLOUDS.map(([x, y, k, d]) => (
        <At key={x} x={x} y={y} k={k}>
          <path className="drift" style={{ animationDelay: `-${d}s` }} d="M-150 34C-190 34-190-14-146-14C-140-58-78-66-58-34C-34-82 44-78 56-26C92-50 142-24 132 10C164 12 160 34 140 34Z" fill="url(#cloud)" />
        </At>
      ))}
    </>
  );
});

/** The land, plus the fixed parts of each station along the path. */
export const Land = memo(function Land() {
  return (
    <>
      <path d={HILLS} fill="url(#hills)" />
      <Mushroom x={-1560} y={752} k={0.7} cap="pink" delay={2} />
      <Mushroom x={-1360} y={760} k={1.15} cap="violet" delay={1} />
      <Mushroom x={-1000} y={742} k={0.6} cap="teal" delay={2} />
      <Mushroom x={440} y={730} k={0.62} cap="teal" delay={3} />
      <Mushroom x={1075} y={742} k={0.95} cap="pink" delay={2} />
      <Mushroom x={1150} y={742} k={0.45} cap="violet" delay={4} />
      <Mushroom x={1560} y={764} k={1.2} cap="teal" delay={1} />
      <Mushroom x={1690} y={752} k={0.6} cap="pink" delay={3} />
      <Mushroom x={2720} y={764} k={1.3} cap="violet" delay={2} />
      <Mushroom x={2850} y={752} k={0.7} cap="teal" delay={5} />
      <Mushroom x={3040} y={764} k={1.05} cap="pink" delay={1} />
      <Mushroom x={4270} y={766} k={1.2} cap="violet" delay={4} />
      <path d={GROUND} fill="url(#ground)" />
      <path d={PATH} fill="url(#path)" />
      <g fill="#fff" opacity=".22">
        {STONES.map((s) => <ellipse key={s.x} cx={s.x} cy={s.y} rx={s.r} ry="6" />)}
      </g>
      <Crystals x={-1210} y={772} k={0.7} tint="teal" />
      <Crystals x={-620} y={772} k={0.6} tint="violet" />
      <Crystals x={1045} y={772} k={0.55} tint="teal" />
      <Crystals x={1640} y={772} k={0.7} tint="violet" />
      <Crystals x={2610} y={772} k={0.8} tint="teal" />
      <Crystals x={3120} y={770} k={0.7} tint="violet" />
      <Crystals x={4180} y={772} k={0.7} tint="teal" />
      <SlideHouse />
      <Portal />
      <StarTower />
      <g stroke="var(--tuft)" strokeWidth="5" strokeLinecap="round" fill="none">
        {TUFTS.map((t) => (
          <g key={t.x} transform={`translate(${t.x} ${t.y})`}>
            <path data-tuft={t.x} d="M0 0q-4-14-14-20M0 0v-26M0 0q4-14 14-20" />
          </g>
        ))}
      </g>
    </>
  );
});

export const Flowers = memo(function Flowers() {
  return FLOWERS.map((f, i) => {
    const [color, glow] = PETALS[f.kind];
    return (
      <At key={i} x={f.x} y={f.y}>
        <path d={`M0 0q-6 ${-f.h / 2} 0 ${-f.h}`} fill="none" stroke="#3FBF9F" strokeWidth="4" />
        <path d={`M-2 ${Math.round(-f.h * 0.35)}q-16-2-20-14q16-2 20 14z`} fill="#3FBF9F" />
        <circle className="glow" cy={-f.h} r="34" fill={`url(#glow-${glow})`} style={{ animationDelay: `-${(i * 0.7).toFixed(1)}s` }} />
        <path d={`M-11 ${-f.h + 2}q-3-15 11-18q14 3 11 18q-11 8-22 0z`} fill={color} />
      </At>
    );
  });
});

function SlideHouse() {
  return (
    <g>
      <circle cx="98" cy="600" r="200" fill="url(#glow-pink)" opacity=".5" />
      <path d="M52 800C66 720 62 600 56 506H140C134 600 132 720 150 800Z" fill="url(#stem)" />
      <path d="M100 534C190 552 200 753 344 768" fill="none" stroke="#5A2FA6" strokeWidth="42" strokeLinecap="round" />
      <path d="M100 528C190 546 200 747 344 762" fill="none" stroke="url(#slide)" strokeWidth="30" strokeLinecap="round" />
      <path className="flow" d="M112 524C190 546 204 738 340 754" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeDasharray="4 30" opacity=".9" />
      <path d="M-8 512C8 488 188 488 204 512C170 530 26 530-8 512Z" fill="#FFE3F1" />
      <path d="M-12 510C-8 452 44 436 98 436S204 452 208 510C160 494 36 494-12 510Z" fill="url(#cap-pink)" />
      <g fill="#FFF6E8">
        <ellipse cx="42" cy="470" rx="14" ry="9" transform="rotate(-18 42 470)" />
        <ellipse cx="100" cy="456" rx="16" ry="8" />
        <ellipse cx="160" cy="474" rx="13" ry="9" transform="rotate(20 160 474)" />
      </g>
      <path d="M82 800v-44a18 18 0 0 1 36 0v44z" fill="#6B3FA0" />
      <circle cx="98" cy="690" r="13" fill="#FFE79A" stroke="#A66FC0" strokeWidth="5" />
      <rect x="44" y="600" width="108" height="36" rx="12" fill="#fff" />
      <text x="98" y="623" textAnchor="middle" fontSize="15" fontWeight="500" fill="#2B1237" style={{ fontFamily: "var(--font-mono)" }}>git push</text>
    </g>
  );
}

function Portal() {
  return (
    <g>
      <circle className="glow" cx="1356" cy="660" r="230" fill="url(#glow-teal)" />
      <path d="M1302 796V566a54 54 0 0 1 108 0v230z" fill="#3B2A8C" />
      <ellipse cx="1356" cy="672" rx="60" ry="128" fill="url(#portal)" />
      <g transform="translate(1356 660) scale(.55 1)">
        <g className="spin" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" opacity=".8">
          <path d="M0-14C30-20 44 20 12 38S-60 20-52-26 10-88 58-64" />
          <path d="M0 14C-30 20-44-20-12-38S60-20 52 26-10 88-58 64" />
        </g>
      </g>
      <path d="M1290 798V566a66 66 0 0 1 132 0v232" fill="none" stroke="#5C46A8" strokeWidth="34" />
      <path d="M1284 798V566a72 72 0 0 1 144 0v232" fill="none" stroke="#A48BE6" strokeWidth="12" strokeDasharray="38 7" />
      <path d="M1096 756q0-16 16-16h140q18 0 18 16t-18 16h-140q-16 0-16-16z" fill="#7A4F9E" />
      <ellipse cx="1256" cy="756" rx="10" ry="14" fill="#E9CFA8" />
      <path d={fringe(76, 6)} transform="translate(1176 744)" fill="url(#grass)" />
    </g>
  );
}

function StarTower() {
  return (
    <g>
      <circle className="glow" cx="3922" cy="250" r="190" fill="url(#glow-gold)" />
      <path d="M3868 772L3884 268H3960L3976 772Z" fill="url(#rock)" />
      <path d="M3930 268H3960L3976 772H3936Z" fill="#2B1A66" opacity=".3" />
      <rect x="3904" y="296" width="36" height="448" rx="18" fill="#2A1A66" />
      <path d="M3922 164l15 34 37 3-28 25 9 36-33-19-33 19 9-36-28-25 37-3z" fill="#FFE079" />
      <path d="M3870 268h104l-10 16h-84z" fill="#C9AEF5" />
      <g fontSize="20" textAnchor="end" className="tower-scale" style={LABEL}>
        <text x="3866" y="318">100</text><text x="3862" y="424">75</text><text x="3858" y="530">50</text><text x="3854" y="636">25</text>
      </g>
      <rect data-w="puck" x="3896" y="708" width="52" height="24" rx="12" fill="#FFE079" />
      <path d={fringe(80, 8)} transform="translate(3922 768)" fill="url(#grass)" />
    </g>
  );
}
