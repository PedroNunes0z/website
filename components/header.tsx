"use client";

import { LogIn, LogOut, Menu, X } from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { authClient } from "@/lib/auth-client";

const links = [
  { href: "/#skills", label: "Skills" },
  { href: "/#sobre", label: "Sobre" },
  { href: "/projetos", label: "Projetos" },
  { href: "/artigos", label: "Artigos" },
  { href: "/games", label: "Games" },
];

function firstName(name: string) {
  return name.trim().split(/\s+/)[0] ?? name;
}

function UserBadge({ name, image, signingOut, onSignOut }: { name: string; image?: string | null; signingOut: boolean; onSignOut: () => void }) {
  return (
    <div className="user-badge">
      <span className="user-badge-avatar" aria-hidden="true">
        {image ? <Image src={image} alt="" width={28} height={28} /> : name.slice(0, 1).toUpperCase()}
      </span>
      <span className="user-badge-name">
        <small>Logado</small>
        <strong>{firstName(name)}</strong>
      </span>
      <button className="user-badge-out" type="button" onClick={onSignOut} disabled={signingOut} title="Sair da conta" aria-label="Sair da conta">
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
    // O fio de têmpera do header só acende depois do hero, quando o header
    // passa a flutuar sobre conteúdo.
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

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

  return (
    <header className={scrolled ? "site-header is-scrolled" : "site-header"}>
      <div className="shell header-inner">
        <Link href="/" className="brand" aria-label="Pedro Nunes, página inicial">
          Pedro Nunes<span>.</span>
        </Link>

        <button
          className="menu-button"
          type="button"
          aria-expanded={open}
          aria-controls="primary-navigation"
          onClick={() => setOpen((value) => !value)}
        >
          <span className="sr-only">{open ? "Fechar menu" : "Abrir menu"}</span>
          {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
        </button>

        <nav id="primary-navigation" className={open ? "nav nav-open" : "nav"} aria-label="Principal">
          {links.map((link) => (
            <Link key={link.href} href={link.href} onClick={() => setOpen(false)}>
              {link.label}
            </Link>
          ))}
          <a className="nav-cta" href="mailto:contato.pedronunes.dev@gmail.com">
            Vamos conversar
          </a>
          <div className="nav-account">
            {isPending ? (
              <span className="nav-account-loading" aria-hidden="true" />
            ) : user ? (
              <UserBadge name={user.name || "Leitor"} image={user.image} signingOut={signingOut} onSignOut={() => void signOut()} />
            ) : (
              <Link className="nav-signin" href={signInHref} onClick={() => setOpen(false)}>
                <LogIn size={14} aria-hidden="true" /> Entrar
              </Link>
            )}
          </div>
        </nav>
      </div>
    </header>
  );
}
