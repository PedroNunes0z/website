"use client";

import { ArrowUpRight, LogIn, LogOut, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { authClient } from "@/lib/auth-client";

const links = [
  { href: "/#skills", label: "Skills", match: null },
  { href: "/#sobre", label: "Sobre", match: null },
  { href: "/projetos", label: "Projetos", match: "/projetos" },
  { href: "/artigos", label: "Artigos", match: "/artigos" },
  { href: "/games", label: "Games", match: "/games" },
];

function firstName(name: string) {
  return name.trim().split(/\s+/)[0] ?? name;
}

function UserBadge({
  name,
  image,
  signingOut,
  onSignOut,
  onNavigate,
}: {
  name: string;
  image?: string | null;
  signingOut: boolean;
  onSignOut: () => void;
  onNavigate: () => void;
}) {
  return (
    <div className="user-badge">
      <Link href="/perfil" className="user-badge-link" onClick={onNavigate} title="Ver meu perfil e atividade">
        <span className="user-badge-avatar" aria-hidden="true">
          {image ? <Image src={image} alt="" width={28} height={28} /> : name.slice(0, 1).toUpperCase()}
        </span>
        <span className="user-badge-name">
          <small>Perfil</small>
          <strong>{firstName(name)}</strong>
        </span>
      </Link>
      <button
        className="user-badge-out"
        type="button"
        onClick={onSignOut}
        disabled={signingOut}
        title="Sair da conta"
        aria-label="Sair da conta"
      >
        {signingOut ? <span className="user-badge-dot" /> : <LogOut size={14} aria-hidden="true" />}
      </button>
    </div>
  );
}

export function Header() {
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const pathname = usePathname();
  const { data, isPending, refetch } = authClient.useSession();
  const user = data?.user;

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onResize = () => {
      if (window.innerWidth > 860) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  const signOut = async () => {
    setSigningOut(true);
    try {
      await authClient.signOut();
      await refetch?.();
    } finally {
      setSigningOut(false);
    }
  };

  const signInHref = `/auth/sign-in?redirectTo=${encodeURIComponent(pathname || "/")}`;

  const isActive = (match: string | null) => {
    if (!match || !pathname) return false;
    return pathname === match || pathname.startsWith(`${match}/`);
  };

  return (
    <>
      <header className={scrolled ? "site-header is-scrolled" : "site-header"}>
        <div className="shell header-inner">
          <Link href="/" className="brand" aria-label="Pedro Nunes, página inicial" onClick={() => setOpen(false)}>
            Pedro Nunes<span className="brand-dot">.</span>
          </Link>

          <button
            className={open ? "menu-button is-open" : "menu-button"}
            type="button"
            aria-expanded={open}
            aria-controls="mobile-sidebar"
            aria-label={open ? "Fechar menu" : "Abrir menu"}
            onClick={() => setOpen((value) => !value)}
          >
            <span className="menu-bars" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
          </button>

          <nav id="primary-navigation" className="nav" aria-label="Principal">
            <div className="nav-links">
              {links.map((link) => {
                const active = isActive(link.match);
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    className={active ? "nav-link is-active" : "nav-link"}
                    aria-current={active ? "page" : undefined}
                  >
                    {link.label}
                  </Link>
                );
              })}
            </div>

            <div className="nav-actions">
              <a className="nav-cta" href="mailto:contato.pedronunes.dev@gmail.com">
                <span>Vamos conversar</span>
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>

              <div className="nav-account">
                {isPending ? (
                  <span className="nav-account-loading" aria-hidden="true" />
                ) : user ? (
                  <UserBadge
                    name={user.name || "Leitor"}
                    image={user.image}
                    signingOut={signingOut}
                    onSignOut={() => void signOut()}
                    onNavigate={() => setOpen(false)}
                  />
                ) : (
                  <Link className="nav-signin" href={signInHref}>
                    <LogIn size={14} aria-hidden="true" />
                    <span>Entrar</span>
                  </Link>
                )}
              </div>
            </div>
          </nav>
        </div>
      </header>

      {open ? (
        <div className="mobile-drawer" role="dialog" aria-modal="true" aria-label="Menu de navegação" id="mobile-sidebar">
          <div className="mobile-drawer-backdrop" aria-hidden="true" onClick={() => setOpen(false)} />
          <aside className="mobile-drawer-panel">
            <div className="mobile-drawer-head">
              <Link href="/" className="brand" onClick={() => setOpen(false)}>
                Pedro Nunes<span className="brand-dot">.</span>
              </Link>
              <button
                type="button"
                className="mobile-drawer-close"
                onClick={() => setOpen(false)}
                aria-label="Fechar menu"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <nav className="mobile-drawer-links" aria-label="Navegação mobile">
              {links.map((link, index) => {
                const active = isActive(link.match);
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    className={active ? "mobile-drawer-link is-active" : "mobile-drawer-link"}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setOpen(false)}
                  >
                    <span className="mobile-drawer-index">0{index + 1}</span>
                    <span className="mobile-drawer-label">{link.label}</span>
                    <ArrowUpRight size={15} className="mobile-drawer-arrow" aria-hidden="true" />
                  </Link>
                );
              })}
            </nav>

            <div className="mobile-drawer-foot">
              <a
                className="nav-cta mobile-drawer-cta"
                href="mailto:contato.pedronunes.dev@gmail.com"
                onClick={() => setOpen(false)}
              >
                <span>Vamos conversar</span>
                <ArrowUpRight size={15} aria-hidden="true" />
              </a>

              <div className="mobile-drawer-account">
                {isPending ? (
                  <span className="nav-account-loading" aria-hidden="true" />
                ) : user ? (
                  <UserBadge
                    name={user.name || "Leitor"}
                    image={user.image}
                    signingOut={signingOut}
                    onSignOut={() => void signOut()}
                    onNavigate={() => setOpen(false)}
                  />
                ) : (
                  <Link className="nav-signin mobile-drawer-signin" href={signInHref} onClick={() => setOpen(false)}>
                    <LogIn size={15} aria-hidden="true" />
                    <span>Entrar na conta</span>
                  </Link>
                )}
              </div>
            </div>
          </aside>
        </div>
      ) : null}
    </>
  );
}
