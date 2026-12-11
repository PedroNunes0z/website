import "@neondatabase/auth/ui/css";
import { AuthView } from "@neondatabase/auth/react/ui";
import GradientASCII from "@/components/GradientASCII";

export default async function AuthPage({ params }: { params: Promise<{ path: string }> }) {
  const { path } = await params;
  return (
    <main className="auth-layout">
      <div className="auth-eclipse" aria-hidden="true">
        <GradientASCII
          colors={["#78350f", "#f59e0b", "#ffffff"]}
          shape="eclipse"
          characters=" 01"
          cellSize={15}
          density={0.8}
          glyphOpacity={0.85}
          glow={0.2}
          depthOfField={0}
          flicker={0.2}
          softness={0.5}
          scale={0.75}
          flow={0.5}
          speed={1}
          gradientOpacity={0.9}
          grain={0.08}
          variation={7}
          mouseInteraction
          scrambleRadius={0.1}
          clickEffect="wave"
          intro
          lightMode={false}
        />
      </div>
      <div className="auth-form-side">
        <div className="auth-form-box">
          <AuthView path={path} cardHeader={<></>} />
        </div>
      </div>
    </main>
  );
}
