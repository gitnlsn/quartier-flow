"use client";

import { cn } from "cn";
import { Check, ChevronsUpDown, Home } from "lucide-react";
import { type ReactNode, createContext, useContext, useState } from "react";

import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { type ResidentUnit, SELECTED_UNIT_COOKIE } from "./condo-nav";

type UnitState = {
	units: ResidentUnit[];
	scopedUnits: ResidentUnit[];
	scopeByCondo: boolean;
	managedCondoIds: string[];
	selected: ResidentUnit | null;
	select: (id: string) => void;
	onSelectCondo?: (condominiumId: string) => void;
};

const UnitContext = createContext<UnitState>({
	units: [],
	scopedUnits: [],
	scopeByCondo: false,
	managedCondoIds: [],
	selected: null,
	select: () => {},
});

export function UnitProvider({
	units,
	selectedId,
	activeCondoId = null,
	managedCondoIds = [],
	onSelectCondo,
	children,
}: {
	units: ResidentUnit[];
	selectedId: string | null;
	/**
	 * When the sidebar has a condominium switcher (admins / síndicos),
	 * "Minha área" follows that single condominium selector instead of keeping
	 * a second condominium picker.
	 */
	activeCondoId?: string | null;
	managedCondoIds?: string[];
	onSelectCondo?: (condominiumId: string) => void;
	children: ReactNode;
}) {
	const [current, setCurrent] = useState(selectedId);
	const scopeByCondo =
		activeCondoId !== null &&
		units.some((u) => managedCondoIds.includes(u.condominiumId));
	const scopedUnits = scopeByCondo
		? units.filter((u) => u.condominiumId === activeCondoId)
		: units;
	const selected =
		scopedUnits.find((u) => u.id === current) ??
		scopedUnits.find((u) => u.id === selectedId) ??
		scopedUnits[0] ??
		null;

	function select(id: string) {
		setCurrent(id);
		// Preference only: the layout reads it to reopen this unit next time.
		document.cookie = `${SELECTED_UNIT_COOKIE}=${id}; path=/painel; max-age=31536000; samesite=lax`;
	}

	return (
		<UnitContext.Provider
			value={{
				units,
				scopedUnits,
				scopeByCondo,
				managedCondoIds,
				selected,
				select,
				onSelectCondo,
			}}
		>
			{children}
		</UnitContext.Provider>
	);
}

export const useSelectedUnit = () => useContext(UnitContext);

/**
 * Unit picker at the head of "Minha área":
 * - When a top condominium switcher is active (`scopeByCondo === true`), it
 *   only shows/picks units of that condominium (no duplicate condo selector).
 * - For resident-only users (`scopeByCondo === false`), it is the sole
 *   condominium + unit selector.
 */
export function UnitSwitcher({ className }: { className?: string }) {
	const {
		units,
		scopedUnits,
		scopeByCondo,
		managedCondoIds,
		selected,
		select,
		onSelectCondo,
	} = useSelectedUnit();
	if (units.length === 0) return null;

	const box =
		"flex min-h-11 w-full items-center gap-2 rounded-md border bg-background px-3 py-2 text-left text-sm";

	if (scopeByCondo) {
		if (!selected || scopedUnits.length === 0) {
			const fallback = units.find((u) =>
				managedCondoIds.includes(u.condominiumId),
			);
			return (
				<div
					className={cn(
						"space-y-1.5 rounded-md border border-dashed px-3 py-2 text-muted-foreground text-xs",
						className,
					)}
				>
					<p>Sem unidade neste condomínio.</p>
					{fallback && onSelectCondo && (
						<button
							type="button"
							onClick={() => onSelectCondo(fallback.condominiumId)}
							className="font-medium text-foreground underline underline-offset-2"
						>
							Ir para {fallback.condominiumName}
						</button>
					)}
				</div>
			);
		}

		const unitFace = (
			<>
				<Home className="size-4 shrink-0" aria-hidden />
				<span className="min-w-0 flex-1 truncate font-medium">
					Unidade {selected.label}
				</span>
			</>
		);

		if (scopedUnits.length === 1) {
			return <div className={cn(box, className)}>{unitFace}</div>;
		}

		return (
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<button
						type="button"
						aria-label={`Unidade selecionada: ${selected.label}. Trocar unidade`}
						className={cn(box, "shadow-xs hover:bg-muted", className)}
					>
						{unitFace}
						<ChevronsUpDown
							className="size-4 shrink-0 text-muted-foreground"
							aria-hidden
						/>
					</button>
				</DropdownMenuTrigger>
				<DropdownMenuContent
					align="start"
					className="app max-h-[70vh] w-(--radix-dropdown-menu-trigger-width) min-w-56 overflow-y-auto"
				>
					<DropdownMenuLabel>Unidades</DropdownMenuLabel>
					{scopedUnits.map((unit) => (
						<DropdownMenuItem
							key={unit.id}
							className="min-h-10"
							onSelect={() => select(unit.id)}
						>
							<span className="flex-1 truncate">Unidade {unit.label}</span>
							{unit.id === selected.id && <Check aria-hidden />}
						</DropdownMenuItem>
					))}
				</DropdownMenuContent>
			</DropdownMenu>
		);
	}

	if (!selected) return null;

	const face = (
		<>
			<Home className="size-4 shrink-0" aria-hidden />
			<span className="min-w-0 flex-1">
				<span className="block truncate font-medium">
					Unidade {selected.label}
				</span>
				<span className="block truncate text-muted-foreground text-xs">
					{selected.condominiumName}
				</span>
			</span>
		</>
	);

	if (units.length === 1)
		return <div className={cn(box, className)}>{face}</div>;

	// Group by condominium so "101" in two buildings can't be confused.
	const byCondo = new Map<string, ResidentUnit[]>();
	for (const unit of units) {
		byCondo.set(unit.condominiumName, [
			...(byCondo.get(unit.condominiumName) ?? []),
			unit,
		]);
	}

	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<button
					type="button"
					aria-label={`Unidade selecionada: ${selected.label}, ${selected.condominiumName}. Trocar unidade`}
					className={cn(box, "shadow-xs hover:bg-muted", className)}
				>
					{face}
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
				{[...byCondo].map(([condoName, condoUnits]) => (
					<div key={condoName}>
						<DropdownMenuLabel className="truncate">
							{condoName}
						</DropdownMenuLabel>
						{condoUnits.map((unit) => (
							<DropdownMenuItem
								key={unit.id}
								className="min-h-10"
								onSelect={() => select(unit.id)}
							>
								<span className="flex-1 truncate">Unidade {unit.label}</span>
								{unit.id === selected.id && <Check aria-hidden />}
							</DropdownMenuItem>
						))}
					</div>
				))}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
