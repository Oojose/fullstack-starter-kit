/**
 * Small routing layer on top of TanStack Router that offers the same component/hook names the
 * original app used (Routes, Route, Link, NavLink, Navigate, Outlet, useNavigate, useParams,
 * useLocation, useSearchParams). TanStack Router owns the URL; this file only matches the
 * app's JSX route table against it.
 */
import {
  Children,
  createContext,
  Fragment,
  isValidElement,
  useContext,
  useEffect,
  useMemo,
  type AnchorHTMLAttributes,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
} from "react";
import { useLocation as useTsLocation, useRouter } from "@tanstack/react-router";

type RouteProps = { path?: string; index?: boolean; element?: ReactNode; children?: ReactNode };

export function Route(_props: RouteProps): null {
  return null;
}

type Flat = { pattern: string[]; chain: ReactNode[]; score: number };

function seg(p: string) {
  return p.split("/").filter(Boolean);
}

function flatten(children: ReactNode, base: string[], chain: ReactNode[], out: Flat[]) {
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    const el = child as ReactElement<RouteProps>;
    if (el.type === Fragment) {
      flatten(el.props.children, base, chain, out);
      return;
    }
    const { path, index, element, children: kids } = el.props;
    const own = path ? (path.startsWith("/") ? seg(path) : [...base, ...seg(path)]) : base;
    const nextChain = [...chain, element ?? <Outlet />];
    if (kids) flatten(kids, own, nextChain, out);
    if (index || path !== undefined) {
      const score = own.reduce((s, x) => s + (x === "*" ? 0 : x.startsWith(":") ? 2 : 3), 0);
      out.push({ pattern: own, chain: nextChain, score });
    }
  });
}

function match(pattern: string[], parts: string[]): Record<string, string> | null {
  const params: Record<string, string> = {};
  let i = 0;
  for (const p of pattern) {
    if (p === "*") {
      params["*"] = parts.slice(i).join("/");
      return params;
    }
    const optional = p.endsWith("?");
    const name = optional ? p.slice(0, -1) : p;
    const part = parts[i];
    if (part === undefined) {
      if (optional) continue;
      return null;
    }
    if (name.startsWith(":")) params[name.slice(1)] = decodeURIComponent(part);
    else if (name !== part) return null;
    i++;
  }
  return i === parts.length ? params : null;
}

const ParamsCtx = createContext<Record<string, string>>({});
const OutletCtx = createContext<ReactNode>(null);

export function Routes({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const routes = useMemo(() => {
    const out: Flat[] = [];
    flatten(children, [], [], out);
    return out.sort((a, b) => b.score - a.score);
  }, [children]);
  const parts = seg(pathname);
  for (const r of routes) {
    const params = match(r.pattern, parts);
    if (!params) continue;
    let node: ReactNode = null;
    for (let i = r.chain.length - 1; i >= 0; i--) {
      node = <OutletCtx.Provider value={node}>{r.chain[i]}</OutletCtx.Provider>;
    }
    return <ParamsCtx.Provider value={params}>{node}</ParamsCtx.Provider>;
  }
  return null;
}

export function Outlet() {
  return <>{useContext(OutletCtx)}</>;
}

export function useParams<T extends Record<string, string | undefined> = Record<string, string | undefined>>(): T {
  return useContext(ParamsCtx) as T;
}

export function useLocation() {
  const loc = useTsLocation();
  return {
    pathname: loc.pathname,
    search: loc.searchStr ?? "",
    hash: loc.hash ? `#${loc.hash}` : "",
    state: loc.state as unknown,
  };
}

function resolveTo(to: string, from: string) {
  if (to.startsWith("/") || /^[a-z]+:/i.test(to)) return to;
  const base = seg(from);
  for (const p of seg(to)) {
    if (p === "..") base.pop();
    else if (p !== ".") base.push(p);
  }
  return "/" + base.join("/");
}

type NavOpts = { replace?: boolean; state?: unknown };

export function useNavigate() {
  const router = useRouter();
  const { pathname } = useLocation();
  return (to: string | number, opts?: NavOpts) => {
    if (typeof to === "number") {
      router.history.go(to);
      return;
    }
    const href = resolveTo(to, pathname);
    if (opts?.replace) router.history.replace(href);
    else router.history.push(href);
  };
}

export function Navigate({ to, replace }: { to: string; replace?: boolean }) {
  const navigate = useNavigate();
  useEffect(() => {
    navigate(to, { replace });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [to]);
  return null;
}

type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & { to: string; replace?: boolean; state?: unknown };

export function Link({ to, replace, state: _state, onClick, ...rest }: LinkProps) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const href = resolveTo(to, pathname);
  return (
    <a
      {...rest}
      href={href}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || rest.target) return;
        e.preventDefault();
        navigate(href, { replace });
      }}
    />
  );
}

type NavState = { isActive: boolean; isPending: boolean };
type NavLinkProps = Omit<LinkProps, "className" | "style" | "children"> & {
  end?: boolean;
  className?: string | ((s: NavState) => string | undefined);
  style?: CSSProperties | ((s: NavState) => CSSProperties | undefined);
  children?: ReactNode | ((s: NavState) => ReactNode);
};

export function NavLink({ to, end, className, style, children, ...rest }: NavLinkProps) {
  const { pathname } = useLocation();
  const href = resolveTo(to, pathname);
  const isActive = end ? pathname === href : pathname === href || pathname.startsWith(href.endsWith("/") ? href : href + "/");
  const s = { isActive, isPending: false };
  return (
    <Link
      {...rest}
      to={href}
      aria-current={isActive ? "page" : undefined}
      className={typeof className === "function" ? className(s) : className}
      style={typeof style === "function" ? style(s) : style}
    >
      {typeof children === "function" ? children(s) : children}
    </Link>
  );
}

export function useSearchParams(): [URLSearchParams, (next: URLSearchParams | Record<string, string>, opts?: NavOpts) => void] {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const set = (next: URLSearchParams | Record<string, string>, opts?: NavOpts) => {
    const qs = new URLSearchParams(next as Record<string, string>).toString();
    navigate(pathname + (qs ? `?${qs}` : ""), opts);
  };
  return [params, set];
}
