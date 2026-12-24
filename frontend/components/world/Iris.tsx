import type { Face, Gear } from "@/lib/world/engine";

const ARMS = [0, 1, 2, 3, 4];

/** The mascot. Her shape is drawn here; the engine moves the parts marked `data-w`. */
export function Iris({ face, gear }: { face: Face; gear: Gear }) {
  return (
    <>
      <circle data-w="halo" r="200" fill="url(#glow-gold)" opacity=".55" transform="translate(1040 370)" />
      {ARMS.map((i) => (
        <g key={i}>
          <path data-w={`arm${i}`} fill="#D85A30" />
          <path data-w={`dots${i}`} fill="none" stroke="#F4A88C" strokeWidth="5.5" strokeDasharray="0 11" strokeLinecap="round" />
        </g>
      ))}
      <g data-w="body" transform="translate(1040 370)">
        <ellipse rx="66" ry="60" fill="#F0997B" />
        <ellipse cx="-26" cy="-32" rx="16" ry="9" transform="rotate(-28 -26 -32)" fill="#F9C2AE" />
        <g data-w="look">
          <ellipse cx="-33" cy="16" rx="12" ry="8" fill="#F9C2AE" />
          <ellipse cx="33" cy="16" rx="12" ry="8" fill="#F9C2AE" />
          <g data-w="eyes" visibility={face === "open" || face === "worried" ? "visible" : "hidden"}>
            <ellipse cx="-21" cy="-8" rx="13" ry="17" fill="#2B1237" />
            <ellipse cx="21" cy="-8" rx="13" ry="17" fill="#2B1237" />
            <circle cx="-17" cy="-14" r="4.5" fill="#fff" />
            <circle cx="25" cy="-14" r="4.5" fill="#fff" />
          </g>
          <g fill="none" stroke="#2B1237" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
            {face === "happy" && (
              <>
                <path d="M-33-6q12-15 24 0M9-6q12-15 24 0" />
                <path d="M-11 12h22q-2 15-11 15t-11-15z" fill="#8C2438" />
              </>
            )}
            {face === "sleep" && <path d="M-33-6q12 11 24 0M9-6q12 11 24 0M-4 16h8" />}
            {face === "dizzy" && <path d="M-30-17l18 18M-12-17l-18 18M12-17l18 18M30-17L12 1M-12 20q6-8 12 0t12 0" />}
            {face === "worried" && <path d="M-34-28l18-7M34-28l-18-7M-8 22q8-9 16 0" />}
            {gear === "glasses" && <g stroke="#3E63D8"><circle cx="-22" cy="-7" r="22" /><circle cx="22" cy="-7" r="22" /></g>}
          </g>
        </g>
        {gear === "hat" && (
          <g transform="rotate(-7) translate(0 -46)">
            <path d="M-46 4C-34-40-22-84 20-112C44-120 52-104 34-94C30-60 38-30 48 4Z" fill="#6B3FD0" />
            <path d="M-46 4C-34-40-22-84 20-112C-2-70 0-30 4 4Z" fill="#8A5CF0" />
            <ellipse cy="6" rx="76" ry="14" fill="#5A2FC0" />
            <path d="M-46 2q46 14 94 0l-4-16q-44 12-86 0z" fill="#FFD25E" />
            <path d="M-6-52l4 9 10 1-7 7 2 10-9-5-9 5 2-10-7-7 10-1z" fill="#FFE79A" />
          </g>
        )}
      </g>
    </>
  );
}
