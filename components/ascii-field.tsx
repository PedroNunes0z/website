import GradientASCII from "@/components/GradientASCII";

// Rampa de têmpera: a brasa entra escura, chega ao laranja do acento e termina
// no azul claro. Acompanha os tokens do globals.css (--orange, --sky, --ice).
const EMBER_RAMP = ["#0e0d0c", "#26180e", "#8f451d", "#e8722e", "#38bdf8", "#a5d8ff"];
const MONO_STACK = '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace';

type AsciiShape = "horizon" | "pinch" | "rise" | "eclipse";

interface AsciiFieldProps {
  shape?: AsciiShape;
  /** Versão discreta para fundos pequenos (cards, aside de login) */
  muted?: boolean;
  cellSize?: number;
  scale?: number;
  className?: string;
  density?: number;
  glyphOpacity?: number;
  speed?: number;
  flow?: number;
  /** Raio do rastro do cursor/toque no campo */
  scrambleRadius?: number;
  clickEffect?: "none" | "wave" | "burst";
}

/**
 * Campo ASCII decorativo na paleta brasa do site.
 * É textura, não conteúdo: usar sempre dentro de um container aria-hidden.
 */
export function AsciiField({
  shape = "eclipse",
  muted = false,
  cellSize = 12,
  scale = 0.9,
  className,
  density = 0.7,
  glyphOpacity,
  speed = 0.45,
  flow = 0.35,
  scrambleRadius = 0.1,
  clickEffect = "none",
}: AsciiFieldProps) {
  return (
    <GradientASCII
      className={className}
      colors={EMBER_RAMP}
      shape={shape}
      characters="/:+*oO0@"
      cellSize={cellSize}
      density={density}
      glyphOpacity={glyphOpacity ?? (muted ? 0.26 : 0.4)}
      glow={muted ? 0.05 : 0.1}
      gradientOpacity={muted ? 0.3 : 0.45}
      flicker={0.06}
      speed={speed}
      flow={flow}
      softness={0.65}
      scale={scale}
      grain={0.06}
      intro={!muted}
      mouseInteraction
      scrambleRadius={scrambleRadius}
      clickEffect={clickEffect}
      fontFamily={MONO_STACK}
    />
  );
}
