"use client";

import { cn } from "cn";
import {
	AlertTriangle,
	Building2,
	CalendarDays,
	Check,
	ChevronsUpDown,
	ClipboardCheck,
	CreditCard,
	FileSpreadsheet,
	FileText,
	Home,
	Landmark,
	LayoutDashboard,
	LayoutGrid,
	LifeBuoy,
	LogOut,
	Megaphone,
	Menu,
	Receipt,
	ReceiptText,
	Settings,
	Users,
	Wallet,
} from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";

import { Button } from "~/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { Separator } from "~/components/ui/separator";
import {
	Sheet,
	SheetContent,
	SheetHeader,
	SheetTitle,
	SheetTrigger,
} from "~/components/ui/sheet";
import { authClient } from "~/lib/auth-client";
import {
	CONDO_BASE,
	LAST_CONDO_COOKIE,
	type ResidentUnit,
	condoPath,
	parseCondoPath,
	switchPath,
} from "./condo-nav";
import { NotificationBell } from "./notification-bell";
import { UnitProvider, UnitSwitcher, useSelectedUnit } from "./unit-context";

type NavItem = {
	href: string;
	label: string;
	icon: ReactNode;
	exact?: boolean;
	/** Opens in a new tab (pages outside the app, e.g. /ajuda). */
	external?: boolean;
};
type NavGroup = {
	title?: string;
	/** Visual emphasis for top-level context sections ("Minha área", "Administradora"). */
	featured?: boolean;
	/** Shown under the title (the unit picker of "Minha área"). */
	header?: ReactNode;
	items: NavItem[];
};
type CondoOption = { id: string; name: string };

/**
 * Sidebar groups. With a condominium selected, its modules come first,
 * grouped by area (docs/features/20); then the personal area and, for
 * administradora admins, the company-level pages.
 */
function buildGroups(
	isAdmin: boolean,
	adminNeedsPlan: boolean,
	hasPlatformBilling: boolean,
	/** Unit picker when the user lives somewhere ("Minha área" belongs to it). */
	unitPicker: ReactNode,
	hasReservations: boolean,
	condoId: string | null,
): NavGroup[] {
	const groups: NavGroup[] = [];
	if (condoId) {
		groups.push(
			{
				items: [
					{
						href: condoPath(condoId),
						label: "Visão geral",
						icon: <LayoutDashboard />,
						exact: true,
					},
				],
			},
			{
				title: "Financeiro",
				items: [
					{
						href: condoPath(condoId, "cobrancas"),
						label: "Cobranças",
						icon: <ReceiptText />,
					},
					{
						href: condoPath(condoId, "despesas"),
						label: "Despesas",
						icon: <Wallet />,
					},
					{
						href: condoPath(condoId, "balancetes"),
						label: "Balancetes",
						icon: <FileSpreadsheet />,
					},
					{
						href: condoPath(condoId, "inadimplencia"),
						label: "Inadimplência",
						icon: <AlertTriangle />,
					},
				],
			},
			{
				title: "Operação",
				items: [
					{
						href: condoPath(condoId, "reservas"),
						label: "Reservas",
						icon: <CalendarDays />,
					},
				],
			},
			{
				title: "Comunidade",
				items: [
					{
						href: condoPath(condoId, "avisos"),
						label: "Avisos",
						icon: <Megaphone />,
					},
				],
			},
			{
				title: "Cadastro",
				items: [
					{
						href: condoPath(condoId, "unidades"),
						label: "Unidades e moradores",
						icon: <Users />,
					},
					{
						href: condoPath(condoId, "config"),
						label: "Configurações",
						icon: <Settings />,
					},
				],
			},
		);
	}
	const home: NavItem = {
		href: "/painel",
		label: "Início",
		icon: <Home />,
		exact: true,
	};
	if (!unitPicker) {
		// Not a resident anywhere: no "Minha área", just the home page.
		groups.push({ items: [home] });
	}
	if (unitPicker)
		groups.push({
			title: "Minha área",
			featured: true,
			header: unitPicker,
			items: [
				home,
				{
					href: "/painel/cobrancas",
					label: "Minhas cobranças",
					icon: <Receipt />,
				},
				{
					href: "/painel/balancetes",
					label: "Balancetes",
					icon: <FileSpreadsheet />,
				},
				{
					href: "/painel/avisos",
					label: "Avisos",
					icon: <Megaphone />,
				},
				// The selected unit's condominium has the reservations module on.
				...(hasReservations
					? [
							{
								href: "/painel/reservas",
								label: "Reservar área comum",
								icon: <CalendarDays />,
							},
						]
					: []),
			],
		});
	// Not about a unit: platform invoices and help.
	groups.push({
		items: [
			// Kept after the administradora is closed: last invoices stay payable.
			...(hasPlatformBilling
				? [
						{
							href: "/painel/faturas",
							label: "Faturas do Quartier Flow",
							icon: <FileText />,
						},
					]
				: []),
			{
				href: "/ajuda",
				label: "Ajuda",
				icon: <LifeBuoy />,
				external: true,
			},
		],
	});
	if (isAdmin && adminNeedsPlan) {
		// Registered an administradora but hasn't signed a plan yet.
		groups.push({
			title: "Administradora",
			featured: true,
			items: [
				{
					href: "/painel/comecar",
					label: "Concluir cadastro",
					icon: <ClipboardCheck />,
				},
			],
		});
	} else if (isAdmin) {
		groups.push({
			title: "Administradora",
			featured: true,
			items: [
				{
					href: CONDO_BASE,
					label: "Todos os condomínios",
					icon: <LayoutGrid />,
					exact: true,
				},
				{ href: "/painel/plano", label: "Plano", icon: <CreditCard /> },
				{
					href: "/painel/onboarding",
					label: "Conta de recebimento",
					icon: <Landmark />,
				},
			],
		});
	}
	return groups;
}

function isActive(pathname: string, item: NavItem) {
	return item.exact ? pathname === item.href : pathname.startsWith(item.href);
}

function NavLinks({
	groups,
	onNavigate,
}: {
	groups: NavGroup[];
	onNavigate?: () => void;
}) {
	const pathname = usePathname();
	return (
		<nav className="space-y-6">
			{groups.map((group) => (
				<div
					key={group.title ?? group.items[0]?.href}
					className={cn(
						"space-y-1",
						group.featured && "rounded-xl border bg-muted/45 p-2",
					)}
				>
					{group.title &&
						(group.featured ? (
							<div className="flex items-center gap-2 px-2 py-1">
								<span
									className="h-3.5 w-1 shrink-0 rounded-full bg-primary"
									aria-hidden
								/>
								<p className="font-semibold text-foreground text-xs uppercase tracking-wider">
									{group.title}
								</p>
							</div>
						) : (
							<p className="px-3 font-medium text-muted-foreground text-xs uppercase tracking-wide">
								{group.title}
							</p>
						))}
					{group.header && (
						<div
							className={group.featured ? "px-1 pt-0.5 pb-1.5" : "pt-1 pb-2"}
						>
							{group.header}
						</div>
					)}
					{group.items.map((item) => {
						const active = isActive(pathname, item);
						return (
							<a
								key={item.href}
								href={item.href}
								{...(item.external && { target: "_blank", rel: "noreferrer" })}
								onClick={onNavigate}
								aria-current={active ? "page" : undefined}
								className={cn(
									"flex items-center gap-3 rounded-md px-3 py-2.5 font-medium text-sm transition-colors [&_svg]:size-4",
									active
										? "bg-primary text-primary-foreground"
										: group.featured
											? "text-foreground hover:bg-background/80"
											: "text-foreground hover:bg-muted",
								)}
							>
								{item.icon}
								{item.label}
							</a>
						);
					})}
				</div>
			))}
		</nav>
	);
}

/**
 * Picks the condominium the modules act on. Switching keeps the current
 * module, so an administradora can compare Despesas across buildings.
 */
const RESIDENT_CONDO_PAGES = new Set([
	"/painel/avisos",
	"/painel/cobrancas",
	"/painel/balancetes",
	"/painel/reservas",
]);

function CondoSwitcher({
	condos,
	activeId,
	showAll,
	onSelectCondo,
	className,
}: {
	condos: CondoOption[];
	activeId: string | null;
	showAll: boolean;
	onSelectCondo: (id: string) => void;
	className?: string;
}) {
	const pathname = usePathname();
	const router = useRouter();
	const [filter, setFilter] = useState("");
	const active = condos.find((c) => c.id === activeId);
	const query = filter.trim().toLocaleLowerCase("pt-BR");
	const visible = query
		? condos.filter((c) => c.name.toLocaleLowerCase("pt-BR").includes(query))
		: condos;

	function pick(condoId: string) {
		onSelectCondo(condoId);
		if (pathname.startsWith("/painel/condominios/")) {
			router.push(switchPath(pathname, condoId));
			return;
		}
		if (pathname.startsWith("/painel/balancetes/")) {
			router.push("/painel/balancetes");
			return;
		}
		if (RESIDENT_CONDO_PAGES.has(pathname)) {
			return;
		}
		router.push(condoPath(condoId));
	}

	return (
		<DropdownMenu onOpenChange={(open) => !open && setFilter("")}>
			<DropdownMenuTrigger asChild>
				<button
					type="button"
					className={cn(
						"flex min-h-11 w-full items-center gap-2 rounded-md border bg-background px-3 py-2 text-left text-sm shadow-xs hover:bg-muted",
						className,
					)}
				>
					<Building2 className="size-4 shrink-0" aria-hidden />
					<span className="min-w-0 flex-1">
						<span className="block text-muted-foreground text-xs">
							Condomínio
						</span>
						<span className="block truncate font-medium">
							{active?.name ?? "Escolha um condomínio"}
						</span>
					</span>
					<ChevronsUpDown
						className="size-4 shrink-0 text-muted-foreground"
						aria-hidden
					/>
				</button>
			</DropdownMenuTrigger>
			<DropdownMenuContent
				align="start"
				className="app max-h-[70vh] w-(--radix-dropdown-menu-trigger-width) min-w-64 overflow-y-auto"
			>
				{condos.length > 8 && (
					<div className="p-1">
						<input
							value={filter}
							onChange={(e) => setFilter(e.target.value)}
							// Typing must not trigger the menu's type-ahead.
							onKeyDown={(e) => e.stopPropagation()}
							placeholder="Buscar condomínio"
							aria-label="Buscar condomínio"
							className="h-10 w-full rounded-md border bg-background px-3 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
						/>
					</div>
				)}
				<DropdownMenuLabel>Condomínios</DropdownMenuLabel>
				{visible.map((condo) => (
					<DropdownMenuItem
						key={condo.id}
						className="min-h-10"
						onSelect={() => pick(condo.id)}
					>
						<span className="flex-1 truncate">{condo.name}</span>
						{condo.id === activeId && <Check aria-hidden />}
					</DropdownMenuItem>
				))}
				{visible.length === 0 && (
					<p className="px-2 py-2 text-muted-foreground text-sm">
						Nenhum condomínio encontrado.
					</p>
				)}
				{showAll && (
					<>
						<DropdownMenuSeparator />
						<DropdownMenuItem
							className="min-h-10"
							onSelect={() => router.push(CONDO_BASE)}
						>
							<LayoutGrid aria-hidden />
							Todos os condomínios
						</DropdownMenuItem>
					</>
				)}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

function SignOut({ className }: { className?: string }) {
	const [pending, setPending] = useState(false);
	const [failed, setFailed] = useState(false);
	return (
		<>
			<Button
				variant="ghost"
				className={cn("justify-start", className)}
				disabled={pending}
				onClick={async () => {
					setPending(true);
					setFailed(false);
					const { error } = await authClient.signOut();
					if (error) {
						// Still signed in: say so instead of bouncing back to the app.
						setPending(false);
						setFailed(true);
						return;
					}
					// Full load: nothing cached from the session stays on screen.
					window.location.assign("/entrar");
				}}
			>
				<LogOut aria-hidden />
				{pending ? "Saindo..." : "Sair"}
			</Button>
			{failed && (
				<p role="alert" className="px-3 text-destructive text-sm">
					Não foi possível sair. Tente novamente.
				</p>
			)}
		</>
	);
}

/**
 * App frame for every user: sidebar on desktop; on phones a top bar and a
 * bottom tab bar with the resident essentials, plus "Mais" for the rest.
 * Administradora admins and síndicos pick a condominium in the switcher;
 * the sidebar then lists that condominium's modules.
 */
type ShellProps = {
	children: ReactNode;
	userName: string;
	userEmail: string;
	contextName: string | null;
	isAdmin: boolean;
	adminNeedsPlan: boolean;
	/** Admin(ned) an administradora that signed a plan (docs/features/18). */
	hasPlatformBilling: boolean;
	isSindico: boolean;
	/** Condominiums the user can open (managed, síndico, or closed archive). */
	condos: CondoOption[];
	lastCondoId: string | null;
};

export function AppShell({
	units,
	selectedUnitId,
	...props
}: ShellProps & {
	/** Units the user lives in; "Minha área" shows one at a time. */
	units: ResidentUnit[];
	selectedUnitId: string | null;
}) {
	const pathname = usePathname();
	const { condos, lastCondoId } = props;
	const fromUrl = parseCondoPath(pathname)?.condominiumId;
	const known = (id: string | null | undefined) =>
		id && condos.some((c) => c.id === id) ? id : null;
	const [chosenCondoId, setChosenCondoId] = useState<string | null>(
		() => known(lastCondoId) ?? condos[0]?.id ?? null,
	);
	const hasCondos = condos.length > 0;
	const activeCondoId = hasCondos
		? (known(fromUrl) ?? known(chosenCondoId) ?? condos[0]?.id ?? null)
		: null;

	function selectCondo(id: string) {
		setChosenCondoId(id);
		document.cookie = `${LAST_CONDO_COOKIE}=${id}; path=/painel; max-age=31536000; samesite=lax`;
	}

	return (
		<UnitProvider
			units={units}
			selectedId={selectedUnitId}
			activeCondoId={activeCondoId}
			managedCondoIds={condos.map((c) => c.id)}
			onSelectCondo={selectCondo}
		>
			<Shell
				{...props}
				activeCondoId={activeCondoId}
				onSelectCondo={selectCondo}
			/>
		</UnitProvider>
	);
}

function Shell({
	children,
	userName,
	userEmail,
	contextName,
	isAdmin,
	adminNeedsPlan,
	hasPlatformBilling,
	isSindico,
	condos,
	activeCondoId,
	onSelectCondo,
}: ShellProps & {
	activeCondoId: string | null;
	onSelectCondo: (id: string) => void;
}) {
	const pathname = usePathname();
	const { units, selected: selectedUnit } = useSelectedUnit();
	const [menuOpen, setMenuOpen] = useState(false);

	const hasCondos = condos.length > 0;
	// Sign-up and setup are a focused flow: no tab bar competing with the
	// step's own buttons on phones (the brand still links back to Início).
	const focused =
		pathname.startsWith("/painel/comecar") ||
		pathname.startsWith("/painel/onboarding");

	const groups = buildGroups(
		isAdmin,
		adminNeedsPlan,
		hasPlatformBilling,
		units.length > 0 ? <UnitSwitcher /> : null,
		Boolean(selectedUnit?.reservationsEnabled),
		hasCondos ? activeCondoId : null,
	);
	const switcher = hasCondos ? (
		<CondoSwitcher
			condos={condos}
			activeId={activeCondoId}
			showAll={isAdmin || condos.length > 1}
			onSelectCondo={onSelectCondo}
		/>
	) : null;
	// Bottom tabs on phones: what each role uses every day; the rest is in
	// "Mais". Managers get the selected condominium's main modules.
	const managesCondo = hasCondos && activeCondoId && (isAdmin || isSindico);
	const tabs: NavItem[] = managesCondo
		? [
				{
					href: condoPath(activeCondoId),
					label: "Condomínio",
					icon: <LayoutDashboard />,
					exact: true,
				},
				{
					href: condoPath(activeCondoId, "cobrancas"),
					label: "Cobranças",
					icon: <ReceiptText />,
				},
				{
					href: condoPath(activeCondoId, "inadimplencia"),
					label: "Inadimplência",
					icon: <AlertTriangle />,
				},
			]
		: isAdmin && !adminNeedsPlan
			? [
					{ href: "/painel", label: "Início", icon: <Home />, exact: true },
					{
						href: CONDO_BASE,
						label: "Condomínios",
						icon: <LayoutGrid />,
						exact: true,
					},
				]
			: [
					{ href: "/painel", label: "Início", icon: <Home />, exact: true },
					{ href: "/painel/cobrancas", label: "Cobranças", icon: <Receipt /> },
					...(selectedUnit?.reservationsEnabled
						? [
								{
									href: "/painel/reservas",
									label: "Reservar",
									icon: <CalendarDays />,
								},
							]
						: []),
				];

	const brand = (
		<a href="/painel" className="block min-w-0">
			<span className="font-bold font-sans text-lg tracking-tight">
				Quartier Flow
			</span>
			{contextName && (
				<span className="block truncate text-muted-foreground text-xs">
					{contextName}
				</span>
			)}
		</a>
	);

	const user = (
		<div className="min-w-0 px-3">
			<p className="truncate font-medium text-sm">{userName || userEmail}</p>
			<p className="truncate text-muted-foreground text-xs">{userEmail}</p>
		</div>
	);

	return (
		<div className="app min-h-screen">
			{/* Desktop sidebar */}
			<aside className="fixed inset-y-0 left-0 hidden w-64 flex-col border-r bg-card p-4 md:flex">
				<div className="mb-4 flex items-start justify-between gap-2 pl-3">
					{brand}
					<NotificationBell className="-mt-2" />
				</div>
				{switcher && <div className="mb-6">{switcher}</div>}
				<div className="flex-1 overflow-y-auto">
					<NavLinks groups={groups} />
				</div>
				<Separator className="my-4" />
				{user}
				<SignOut className="mt-2 w-full" />
			</aside>

			{/* Mobile top bar: brand and, for managers, the condominium switcher */}
			<header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b bg-card/95 px-4 py-3 backdrop-blur md:hidden">
				{switcher ? (
					// The switcher needs the room: brand without the subtitle.
					<a
						href="/painel"
						className="shrink-0 font-bold font-sans text-lg tracking-tight"
					>
						Quartier Flow
					</a>
				) : (
					brand
				)}
				{switcher ? (
					<div className="min-w-0 max-w-64 flex-1">{switcher}</div>
				) : (
					// Residents only: their unit takes the switcher's place.
					selectedUnit && (
						<div className="ml-auto w-1/2 max-w-56 shrink-0">
							<UnitSwitcher />
						</div>
					)
				)}
				<NotificationBell className="-mr-2" />
			</header>

			<main
				className={cn(
					"px-4 pt-6 md:ml-64 md:px-8 md:pt-10 md:pb-10",
					focused ? "pb-10" : "pb-28",
				)}
			>
				<div className="mx-auto max-w-5xl">{children}</div>
			</main>

			{/* Mobile bottom tab bar */}
			<nav
				aria-label="Navegação principal"
				className={cn(
					"fixed inset-x-0 bottom-0 z-30 grid border-t bg-card pb-[env(safe-area-inset-bottom)] md:hidden",
					tabs.length === 3
						? "grid-cols-4"
						: tabs.length === 2
							? "grid-cols-3"
							: "grid-cols-2",
					focused && "hidden",
				)}
			>
				{tabs.map((tab) => {
					const active = isActive(pathname, tab);
					return (
						<a
							key={tab.href}
							href={tab.href}
							aria-current={active ? "page" : undefined}
							className={cn(
								"flex flex-col items-center gap-1 py-2.5 font-medium text-xs [&_svg]:size-5",
								active ? "text-foreground" : "text-muted-foreground",
							)}
						>
							{tab.icon}
							{tab.label}
						</a>
					);
				})}
				<Sheet open={menuOpen} onOpenChange={setMenuOpen}>
					<SheetTrigger asChild>
						<button
							type="button"
							className="flex flex-col items-center gap-1 py-2.5 font-medium text-muted-foreground text-xs [&_svg]:size-5"
						>
							<Menu />
							Mais
						</button>
					</SheetTrigger>
					<SheetContent side="bottom" className="app max-h-[85vh] rounded-t-xl">
						<SheetHeader>
							<SheetTitle>Menu</SheetTitle>
						</SheetHeader>
						<div className="space-y-4 overflow-y-auto px-4 pb-6">
							<NavLinks groups={groups} onNavigate={() => setMenuOpen(false)} />
							<Separator />
							{user}
							<SignOut className="w-full" />
						</div>
					</SheetContent>
				</Sheet>
			</nav>
		</div>
	);
}
