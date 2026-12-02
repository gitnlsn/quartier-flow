"use client";

import { cn } from "cn";
import {
	CheckCheck,
	FileText,
	Paperclip,
	Pencil,
	Pin,
	PinOff,
	Plus,
	Trash2,
	Users,
} from "lucide-react";
import { type FormEvent, useState } from "react";

import { Switch } from "~/components/ui/switch";
import {
	ANNOUNCEMENT_PRIORITIES,
	type AnnouncementPriority,
	type AudienceMode,
	PRIORITY_LABEL,
	PRIORITY_TONE,
	STATUS_LABEL,
	STATUS_TONE,
	audienceModeOf,
	audienceSummary,
	formatAnnouncementDateTime,
	toSpDateTimeLocal,
} from "~/lib/announcements";
import { ATTACHMENT_ACCEPT, MAX_ATTACHMENT_BYTES } from "~/lib/expenses";
import { type RouterOutputs, api } from "~/trpc/react";
import { RichText, RichTextEditor } from "../../../_components/rich-text";
import {
	Badge,
	Button,
	Card,
	ConfirmButton,
	EmptyState,
	ErrorMessage,
	Field,
	Input,
	Loading,
	Modal,
	Select,
	errorMessage,
} from "../../../_components/ui";
import { prepareFile } from "./expenses-tab";

type Condo = RouterOutputs["condominium"]["get"];
type ManagementData = RouterOutputs["announcement"]["listForManagement"];
type AnnouncementRow = ManagementData["announcements"][number];
type UnitOption = ManagementData["units"][number];

const formatSize = (bytes: number) =>
	bytes < 1024 * 1024
		? `${Math.max(1, Math.round(bytes / 1024))} KB`
		: `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;

type FormErrors = Partial<
	Record<
		"title" | "body" | "audience" | "publishAt" | "expiresAt" | "file",
		string
	>
>;

function AnnouncementForm({
	condominiumId,
	blocks,
	units,
	editing,
	onSaved,
	onCancel,
}: {
	condominiumId: string;
	blocks: string[];
	units: UnitOption[];
	editing: AnnouncementRow | null;
	onSaved: () => void;
	onCancel: () => void;
}) {
	const initialMode: AudienceMode = editing ? audienceModeOf(editing) : "all";
	const initialScheduled = editing
		? new Date(editing.publishAt) > new Date()
		: false;

	const [title, setTitle] = useState(editing?.title ?? "");
	const [body, setBody] = useState(editing?.body ?? "");
	const [priority, setPriority] = useState<AnnouncementPriority>(
		(editing?.priority as AnnouncementPriority) ?? "normal",
	);
	const [pinned, setPinned] = useState(editing?.pinned ?? false);
	const [pinTouched, setPinTouched] = useState(Boolean(editing));
	const [audienceMode, setAudienceMode] = useState<AudienceMode>(initialMode);
	const [targetBlocks, setTargetBlocks] = useState<string[]>(
		editing?.targetBlocks ?? [],
	);
	const [targetUnitIds, setTargetUnitIds] = useState<string[]>(
		editing?.targetUnitIds ?? [],
	);
	const [unitSearch, setUnitSearch] = useState("");
	const [scheduleEnabled, setScheduleEnabled] = useState(initialScheduled);
	const [publishAt, setPublishAt] = useState(
		editing ? toSpDateTimeLocal(editing.publishAt) : "",
	);
	const [expiresAt, setExpiresAt] = useState(
		editing?.expiresAt ? toSpDateTimeLocal(editing.expiresAt) : "",
	);
	const [file, setFile] = useState<File | null>(null);
	const [removeAttachment, setRemoveAttachment] = useState(false);
	const [errors, setErrors] = useState<FormErrors>({});
	const [message, setMessage] = useState<string | null>(null);
	const [pending, setPending] = useState(false);

	function handlePriorityChange(next: AnnouncementPriority) {
		setPriority(next);
		if (!pinTouched) {
			setPinned(next === "important" || next === "urgent");
		}
	}

	function toggleBlock(block: string) {
		setTargetBlocks((prev) =>
			prev.includes(block) ? prev.filter((b) => b !== block) : [...prev, block],
		);
	}

	function toggleUnit(unitId: string) {
		setTargetUnitIds((prev) =>
			prev.includes(unitId)
				? prev.filter((id) => id !== unitId)
				: [...prev, unitId],
		);
	}

	const filteredUnits = unitSearch.trim()
		? units.filter((u) =>
				u.label
					.toLocaleLowerCase("pt-BR")
					.includes(unitSearch.trim().toLocaleLowerCase("pt-BR")),
			)
		: units;

	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		setMessage(null);
		const local: FormErrors = {};
		if (title.trim().length < 2) local.title = "Informe o título do aviso";
		if (!body.trim()) local.body = "Escreva a mensagem do aviso";
		if (audienceMode === "blocks" && targetBlocks.length === 0) {
			local.audience = "Escolha pelo menos um bloco.";
		}
		if (audienceMode === "units" && targetUnitIds.length === 0) {
			local.audience = "Escolha pelo menos uma unidade.";
		}
		if (scheduleEnabled && !publishAt) {
			local.publishAt = "Informe a data e hora da publicação.";
		}
		setErrors(local);
		if (Object.keys(local).length > 0) return;

		setPending(true);
		try {
			const form = new FormData();
			form.set("title", title.trim());
			form.set("body", body.trim());
			form.set("priority", priority);
			form.set("pinned", String(pinned));
			form.set("audienceMode", audienceMode);
			form.set(
				"targetBlocks",
				JSON.stringify(audienceMode === "blocks" ? targetBlocks : []),
			);
			form.set(
				"targetUnitIds",
				JSON.stringify(audienceMode === "units" ? targetUnitIds : []),
			);
			form.set(
				"publishAt",
				scheduleEnabled
					? publishAt
					: editing && new Date(editing.publishAt) <= new Date()
						? new Date(editing.publishAt).toISOString()
						: "",
			);
			form.set("expiresAt", expiresAt);
			if (removeAttachment) form.set("removeAttachment", "true");
			if (file) {
				const prepared = await prepareFile(file);
				if (prepared.size > MAX_ATTACHMENT_BYTES) {
					setErrors({ file: "Arquivo maior que 4 MB." });
					return;
				}
				form.set("file", prepared);
			}

			const url = editing
				? `/api/avisos/${editing.id}`
				: `/api/condominios/${condominiumId}/avisos`;
			const response = await fetch(url, {
				method: editing ? "PATCH" : "POST",
				body: form,
			});
			if (response.ok) {
				onSaved();
				return;
			}
			const result = (await response.json().catch(() => ({}))) as {
				error?: string;
				fieldErrors?: Record<string, string[] | undefined>;
			};
			if (result.fieldErrors) {
				setErrors(
					Object.fromEntries(
						Object.entries(result.fieldErrors).map(([k, v]) => [k, v?.[0]]),
					) as FormErrors,
				);
				setMessage("Revise os campos destacados.");
			} else {
				setMessage(result.error ?? "Não foi possível salvar. Tente novamente.");
			}
		} catch (error) {
			setMessage(
				error instanceof Error && error.message
					? error.message
					: "Não foi possível salvar. Tente novamente.",
			);
		} finally {
			setPending(false);
		}
	}

	return (
		<form onSubmit={submit} className="space-y-5" noValidate>
			<Field label="Título" error={errors.title}>
				<Input
					value={title}
					maxLength={160}
					placeholder="Ex.: Manutenção da caixa d'água na quinta-feira"
					onChange={(e) => setTitle(e.target.value)}
				/>
			</Field>

			<div className="space-y-1.5">
				<span className="block font-medium text-sm">Mensagem</span>
				<RichTextEditor
					value={body}
					onChange={setBody}
					placeholder="Escreva os detalhes do comunicado, horários e orientações..."
					error={errors.body}
				/>
			</div>

			<div className="grid gap-4 sm:grid-cols-2">
				<Field
					label="Prioridade"
					hint={
						priority === "urgent"
							? "Urgente envia email obrigatório (não pode ser desativado nas preferências)."
							: priority === "important"
								? "Avisos importantes ficam destacados no mural."
								: undefined
					}
				>
					<Select
						value={priority}
						onChange={(e) =>
							handlePriorityChange(e.target.value as AnnouncementPriority)
						}
					>
						{ANNOUNCEMENT_PRIORITIES.map((p) => (
							<option key={p} value={p}>
								{PRIORITY_LABEL[p]}
							</option>
						))}
					</Select>
				</Field>

				<div className="flex items-end">
					<label
						htmlFor="announcement-pinned"
						className="flex min-h-11 w-full items-center justify-between gap-3 rounded-md border px-3 text-sm"
					>
						<span>Fixar no topo do mural</span>
						<Switch
							id="announcement-pinned"
							checked={pinned}
							onCheckedChange={(checked) => {
								setPinTouched(true);
								setPinned(checked);
							}}
						/>
					</label>
				</div>
			</div>

			<div className="space-y-3 rounded-lg border p-4">
				<span className="block font-medium text-sm">Público-alvo</span>
				<div className="grid gap-2 sm:grid-cols-3">
					{[
						{ value: "all" as const, label: "Todo o condomínio" },
						...(blocks.length > 0
							? [{ value: "blocks" as const, label: "Blocos específicos" }]
							: []),
						...(units.length > 0
							? [{ value: "units" as const, label: "Unidades específicas" }]
							: []),
					].map((opt) => (
						<label
							key={opt.value}
							className={cn(
								"flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm",
								audienceMode === opt.value && "border-primary bg-muted/60",
							)}
						>
							<input
								type="radio"
								name="audienceMode"
								className="size-4"
								checked={audienceMode === opt.value}
								onChange={() => setAudienceMode(opt.value)}
							/>
							{opt.label}
						</label>
					))}
				</div>

				{audienceMode === "blocks" && (
					<div className="flex flex-wrap gap-2 pt-1">
						{blocks.map((block) => {
							const checked = targetBlocks.includes(block);
							return (
								<label
									key={block}
									className={cn(
										"flex min-h-10 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm",
										checked && "border-primary bg-muted/60 font-medium",
									)}
								>
									<input
										type="checkbox"
										checked={checked}
										onChange={() => toggleBlock(block)}
										className="size-4"
									/>
									Bloco {block}
								</label>
							);
						})}
					</div>
				)}

				{audienceMode === "units" && (
					<div className="space-y-2 pt-1">
						{units.length > 12 && (
							<Input
								value={unitSearch}
								onChange={(e) => setUnitSearch(e.target.value)}
								placeholder="Filtrar unidade..."
								aria-label="Filtrar unidade"
							/>
						)}
						<div className="grid max-h-44 grid-cols-2 gap-2 overflow-y-auto rounded-md border p-2 sm:grid-cols-4">
							{filteredUnits.map((unit) => {
								const checked = targetUnitIds.includes(unit.id);
								return (
									<label
										key={unit.id}
										className={cn(
											"flex min-h-9 cursor-pointer items-center gap-2 rounded px-2 text-sm hover:bg-muted/50",
											checked && "bg-muted font-medium",
										)}
									>
										<input
											type="checkbox"
											checked={checked}
											onChange={() => toggleUnit(unit.id)}
											className="size-4"
										/>
										<span className="truncate">{unit.label}</span>
									</label>
								);
							})}
						</div>
					</div>
				)}
				{errors.audience && (
					<p role="alert" className="text-destructive text-sm">
						{errors.audience}
					</p>
				)}
			</div>

			<div className="grid gap-4 sm:grid-cols-2">
				<div className="space-y-2">
					<label
						htmlFor="announcement-schedule"
						className="flex min-h-11 items-center justify-between gap-3 rounded-md border px-3 text-sm"
					>
						<span>Agendar publicação</span>
						<Switch
							id="announcement-schedule"
							checked={scheduleEnabled}
							onCheckedChange={setScheduleEnabled}
						/>
					</label>
					{scheduleEnabled && (
						<Field
							label="Publicar em (horário de Brasília)"
							error={errors.publishAt}
						>
							<Input
								type="datetime-local"
								value={publishAt}
								onChange={(e) => setPublishAt(e.target.value)}
							/>
						</Field>
					)}
				</div>

				<Field
					label="Validade / expiração (opcional)"
					hint="Após esta data o aviso sai do mural ativo."
					error={errors.expiresAt}
				>
					<Input
						type="datetime-local"
						value={expiresAt}
						onChange={(e) => setExpiresAt(e.target.value)}
					/>
				</Field>
			</div>

			<div className="space-y-2">
				{editing?.hasAttachment && !removeAttachment && !file && (
					<div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm">
						<span className="inline-flex items-center gap-2 truncate">
							<Paperclip className="size-4 shrink-0" aria-hidden />
							{editing.attachmentName ?? "Anexo atual"}
						</span>
						<Button
							variant="ghost"
							size="sm"
							onClick={() => setRemoveAttachment(true)}
						>
							Remover anexo
						</Button>
					</div>
				)}
				<Field
					label={
						editing?.hasAttachment && !removeAttachment
							? "Substituir anexo (opcional)"
							: "Anexo — imagem ou PDF (opcional)"
					}
					hint="Foto (JPG, PNG, WebP) ou PDF, até 4 MB."
					error={errors.file}
				>
					<Input
						type="file"
						accept={ATTACHMENT_ACCEPT}
						className="py-2"
						onChange={(e) => {
							setFile(e.target.files?.[0] ?? null);
							setRemoveAttachment(false);
						}}
					/>
				</Field>
			</div>

			<ErrorMessage message={message} />

			<div className="flex flex-wrap justify-end gap-2">
				<Button variant="ghost" onClick={onCancel} disabled={pending}>
					Cancelar
				</Button>
				<Button type="submit" pending={pending}>
					{editing
						? "Salvar alterações"
						: scheduleEnabled
							? "Agendar aviso"
							: "Publicar aviso"}
				</Button>
			</div>
		</form>
	);
}

function ReadersModal({
	announcement,
	onClose,
}: {
	announcement: AnnouncementRow | null;
	onClose: () => void;
}) {
	const readers = api.announcement.readers.useQuery(
		{ id: announcement?.id ?? "" },
		{ enabled: Boolean(announcement) },
	);

	return (
		<Modal
			open={announcement !== null}
			onOpenChange={(open) => !open && onClose()}
			title="Confirmações de leitura"
			description={announcement?.title}
		>
			{readers.isLoading ? (
				<Loading />
			) : readers.error ? (
				<ErrorMessage message={errorMessage(readers.error)} />
			) : readers.data ? (
				<div className="space-y-4">
					<p className="rounded-lg bg-muted/60 p-3 text-sm">
						<strong>{readers.data.residentReadCount}</strong> de{" "}
						<strong>{readers.data.targetResidentCount}</strong> morador(es) do
						público-alvo confirmaram a leitura.
					</p>
					{readers.data.readers.length === 0 ? (
						<EmptyState title="Nenhuma leitura registrada ainda">
							Quando os moradores abrirem o aviso no app, o nome e o horário
							aparecem aqui.
						</EmptyState>
					) : (
						<ul className="divide-y rounded-lg border">
							{readers.data.readers.map((r) => (
								<li
									key={r.userId}
									className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm"
								>
									<div className="min-w-0">
										<p className="font-medium">{r.name}</p>
										{r.context && (
											<p className="text-muted-foreground text-xs">
												{r.context}
											</p>
										)}
									</div>
									<span className="inline-flex items-center gap-1 text-muted-foreground text-xs">
										<CheckCheck className="size-3.5 text-success" aria-hidden />
										{formatAnnouncementDateTime(r.readAt)}
									</span>
								</li>
							))}
						</ul>
					)}
				</div>
			) : null}
		</Modal>
	);
}

type Filter = "active" | "scheduled" | "expired" | "all";

/** Management announcements board for administradora admins and síndicos. */
export function AnnouncementsTab({ condo }: { condo: Condo }) {
	const [filter, setFilter] = useState<Filter>("active");
	const [creating, setCreating] = useState(false);
	const [editing, setEditing] = useState<AnnouncementRow | null>(null);
	const [readersFor, setReadersFor] = useState<AnnouncementRow | null>(null);

	const utils = api.useUtils();
	const list = api.announcement.listForManagement.useQuery({
		condominiumId: condo.id,
		filter,
	});

	const invalidate = () =>
		Promise.all([
			utils.announcement.listForManagement.invalidate(),
			utils.announcement.listForResident.invalidate(),
			utils.announcement.byId.invalidate(),
		]);
	const togglePin = api.announcement.togglePin.useMutation({
		onSuccess: invalidate,
	});
	const remove = api.announcement.delete.useMutation({
		onSuccess: invalidate,
	});

	const canManage = list.data?.canManage ?? condo.canManage;
	const unitLabels = new Map(
		(list.data?.units ?? []).map((u) => [u.id, u.label]),
	);

	const tabs: { id: Filter; label: string; count?: number }[] = [
		{ id: "active", label: "Ativos", count: list.data?.counts.active },
		{
			id: "scheduled",
			label: "Agendados",
			count: list.data?.counts.scheduled,
		},
		{ id: "expired", label: "Expirados", count: list.data?.counts.expired },
		{ id: "all", label: "Todos", count: list.data?.counts.all },
	];

	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div className="inline-flex h-10 items-center rounded-lg bg-muted p-1 text-muted-foreground">
					{tabs.map((tab) => (
						<button
							key={tab.id}
							type="button"
							onClick={() => setFilter(tab.id)}
							className={cn(
								"inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md px-3 font-medium text-sm transition-colors",
								filter === tab.id
									? "bg-background text-foreground shadow-sm"
									: "hover:text-foreground",
							)}
						>
							{tab.label}
							{tab.count !== undefined && (
								<span className="text-muted-foreground text-xs">
									{tab.count}
								</span>
							)}
						</button>
					))}
				</div>

				{canManage && (
					<Button onClick={() => setCreating(true)}>
						<Plus aria-hidden /> Novo aviso
					</Button>
				)}
			</div>

			<ErrorMessage
				message={errorMessage(list.error ?? togglePin.error ?? remove.error)}
			/>

			{list.isLoading ? (
				<Loading />
			) : !list.data ? null : list.data.announcements.length === 0 ? (
				<EmptyState
					title={
						filter === "active"
							? "Nenhum aviso ativo no mural"
							: filter === "scheduled"
								? "Nenhum aviso agendado"
								: filter === "expired"
									? "Nenhum aviso expirado"
									: "Nenhum aviso publicado ainda"
					}
				>
					{canManage
						? "Publique comunicados para todo o condomínio, blocos ou unidades específicas."
						: "Os avisos publicados aparecem aqui."}
				</EmptyState>
			) : (
				<div className="space-y-3">
					{list.data.announcements.map((a) => {
						const p = a.priority as AnnouncementPriority;
						const audience = audienceSummary(
							a.targetBlocks,
							a.targetUnitIds,
							unitLabels,
						);
						return (
							<Card
								key={a.id}
								title={
									<span className="flex flex-wrap items-center gap-2">
										{a.title}
										{p !== "normal" && (
											<Badge tone={PRIORITY_TONE[p] ?? "neutral"}>
												{PRIORITY_LABEL[p] ?? a.priority}
											</Badge>
										)}
										{a.pinned && (
											<Badge tone="info">
												<Pin className="size-3" aria-hidden /> Fixado
											</Badge>
										)}
										{a.status !== "published" && (
											<Badge tone={STATUS_TONE[a.status]}>
												{STATUS_LABEL[a.status]}
											</Badge>
										)}
									</span>
								}
								description={
									<span>
										{[
											audience,
											a.status === "scheduled"
												? `Agendado para ${formatAnnouncementDateTime(a.publishAt)}`
												: `Publicado em ${formatAnnouncementDateTime(a.publishAt)}`,
											a.expiresAt
												? `Expira em ${formatAnnouncementDateTime(a.expiresAt)}`
												: null,
											a.authorName ? `por ${a.authorName}` : null,
										]
											.filter(Boolean)
											.join(" · ")}
									</span>
								}
								action={
									canManage ? (
										<div className="flex flex-wrap items-center gap-1">
											<Button
												variant="ghost"
												size="sm"
												pending={
													togglePin.isPending &&
													togglePin.variables?.id === a.id
												}
												onClick={() =>
													togglePin.mutate({ id: a.id, pinned: !a.pinned })
												}
												title={a.pinned ? "Desafixar" : "Fixar no topo"}
												aria-label={a.pinned ? "Desafixar" : "Fixar no topo"}
											>
												{a.pinned ? (
													<PinOff className="size-4" aria-hidden />
												) : (
													<Pin className="size-4" aria-hidden />
												)}
											</Button>
											<Button
												variant="ghost"
												size="sm"
												onClick={() => setEditing(a)}
												title="Editar aviso"
												aria-label="Editar aviso"
											>
												<Pencil className="size-4" aria-hidden />
											</Button>
											<ConfirmButton
												title="Excluir este aviso?"
												description={`“${a.title}” será removido do mural e não ficará mais visível para os moradores.`}
												confirmLabel="Excluir"
												pending={
													remove.isPending && remove.variables?.id === a.id
												}
												onConfirm={() => remove.mutate({ id: a.id })}
											>
												<Trash2 aria-hidden />
												<span className="sr-only">Excluir</span>
											</ConfirmButton>
										</div>
									) : undefined
								}
							>
								<div className="space-y-4">
									<RichText text={a.body} />

									<div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
										<div className="flex flex-wrap items-center gap-2">
											{a.hasAttachment && (
												<a
													href={`/api/avisos/${a.id}/anexo`}
													target="_blank"
													rel="noreferrer"
													className="inline-flex h-9 items-center gap-1.5 rounded-md border px-3 font-medium text-sm hover:bg-muted"
													title={a.attachmentName ?? undefined}
												>
													{a.attachmentType === "application/pdf" ? (
														<FileText className="size-4" aria-hidden />
													) : (
														<Paperclip className="size-4" aria-hidden />
													)}
													{a.attachmentName ?? "Ver anexo"}
													{a.attachmentSize !== null && (
														<span className="text-muted-foreground text-xs">
															{formatSize(a.attachmentSize)}
														</span>
													)}
												</a>
											)}
										</div>

										<Button
											variant="outline"
											size="sm"
											onClick={() => setReadersFor(a)}
										>
											<Users className="size-4" aria-hidden />
											{a.residentReadCount} de {a.targetResidentCount} leram
										</Button>
									</div>
								</div>
							</Card>
						);
					})}
				</div>
			)}

			<Modal
				open={creating || editing !== null}
				onOpenChange={(open) => {
					if (!open) {
						setCreating(false);
						setEditing(null);
					}
				}}
				title={editing ? "Editar aviso" : "Novo aviso"}
				description={
					editing
						? "Atualize o texto, a prioridade, o público ou as datas do aviso."
						: "O aviso aparece no mural e notifica os moradores do público selecionado."
				}
				size="lg"
			>
				{(creating || editing) && (
					<AnnouncementForm
						condominiumId={condo.id}
						blocks={list.data?.blocks ?? []}
						units={list.data?.units ?? []}
						editing={editing}
						onCancel={() => {
							setCreating(false);
							setEditing(null);
						}}
						onSaved={() => {
							setCreating(false);
							setEditing(null);
							void invalidate();
						}}
					/>
				)}
			</Modal>

			<ReadersModal
				announcement={readersFor}
				onClose={() => setReadersFor(null)}
			/>
		</div>
	);
}
