"use client";

import {
	ArrowRight,
	CheckCheck,
	FileText,
	Megaphone,
	Paperclip,
	Pin,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import {
	type AnnouncementPriority,
	PRIORITY_LABEL,
	PRIORITY_TONE,
	audienceSummary,
	formatAnnouncementDateTime,
	stripRichText,
} from "~/lib/announcements";
import { type RouterOutputs, api } from "~/trpc/react";
import { RichText } from "./rich-text";
import {
	Badge,
	Button,
	EmptyState,
	ErrorMessage,
	Loading,
	Modal,
	errorMessage,
} from "./ui";
import { useSelectedUnit } from "./unit-context";

type ResidentAnnouncement =
	RouterOutputs["announcement"]["listForResident"][number];
type DetailedAnnouncement = RouterOutputs["announcement"]["byId"];

const formatSize = (bytes: number) =>
	bytes < 1024 * 1024
		? `${Math.max(1, Math.round(bytes / 1024))} KB`
		: `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;

function PriorityBadge({ priority }: { priority: string }) {
	const p = priority as AnnouncementPriority;
	if (p === "normal") return null;
	return (
		<Badge tone={PRIORITY_TONE[p] ?? "neutral"}>
			{PRIORITY_LABEL[p] ?? priority}
		</Badge>
	);
}

function AnnouncementAttachment({
	id,
	attachmentName,
	attachmentType,
	attachmentSize,
}: {
	id: string;
	attachmentName: string | null;
	attachmentType: string | null;
	attachmentSize: number | null;
}) {
	const href = `/api/avisos/${id}/anexo`;
	const isImage = Boolean(attachmentType?.startsWith("image/"));
	return (
		<div className="space-y-2 rounded-lg border bg-muted/30 p-3">
			{isImage && (
				<a href={href} target="_blank" rel="noreferrer" className="block">
					<img
						src={href}
						alt={attachmentName ?? "Anexo do aviso"}
						className="max-h-96 w-full rounded-md border bg-background object-contain"
					/>
				</a>
			)}
			<a
				href={href}
				target="_blank"
				rel="noreferrer"
				className="inline-flex min-h-10 items-center gap-2 rounded-md px-2 font-medium text-sm hover:bg-muted"
			>
				{attachmentType === "application/pdf" ? (
					<FileText className="size-4 shrink-0" aria-hidden />
				) : (
					<Paperclip className="size-4 shrink-0" aria-hidden />
				)}
				<span className="truncate">{attachmentName ?? "Abrir anexo"}</span>
				{attachmentSize !== null && (
					<span className="shrink-0 text-muted-foreground text-xs">
						{formatSize(attachmentSize)}
					</span>
				)}
			</a>
		</div>
	);
}

function AnnouncementDetailModal({
	announcement,
	open,
	onOpenChange,
}: {
	announcement: (ResidentAnnouncement | DetailedAnnouncement) | null;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const utils = api.useUtils();
	const markRead = api.announcement.markRead.useMutation({
		onSuccess: () =>
			Promise.all([
				utils.announcement.listForResident.invalidate(),
				utils.announcement.byId.invalidate(),
			]),
	});
	const markedIds = useRef(new Set<string>());

	useEffect(() => {
		if (!open || !announcement || announcement.readAt) return;
		if (markedIds.current.has(announcement.id)) return;
		markedIds.current.add(announcement.id);
		markRead.mutate({ id: announcement.id });
	}, [open, announcement, markRead]);

	const audience = announcement
		? audienceSummary(announcement.targetBlocks, announcement.targetUnitIds)
		: "";

	return (
		<Modal
			open={open}
			onOpenChange={onOpenChange}
			title={announcement?.title ?? "Aviso"}
			description={
				announcement
					? [
							"condominiumName" in announcement
								? announcement.condominiumName
								: null,
							formatAnnouncementDateTime(announcement.publishAt),
							announcement.authorName ? `por ${announcement.authorName}` : null,
						]
							.filter(Boolean)
							.join(" · ")
					: undefined
			}
			size="lg"
		>
			{announcement && (
				<div className="space-y-4">
					<div className="flex flex-wrap items-center gap-2">
						<PriorityBadge priority={announcement.priority} />
						{announcement.pinned && (
							<Badge tone="info">
								<Pin className="size-3" aria-hidden /> Fixado
							</Badge>
						)}
						{audience !== "Todo o condomínio" && (
							<Badge tone="neutral">{audience}</Badge>
						)}
						{announcement.readAt && (
							<span className="ml-auto inline-flex items-center gap-1 text-muted-foreground text-xs">
								<CheckCheck className="size-3.5 text-success" aria-hidden />
								Lido em {formatAnnouncementDateTime(announcement.readAt)}
							</span>
						)}
					</div>

					<div className="rounded-lg border bg-card p-4">
						<RichText text={announcement.body} />
					</div>

					{announcement.hasAttachment && (
						<AnnouncementAttachment
							id={announcement.id}
							attachmentName={announcement.attachmentName}
							attachmentType={announcement.attachmentType}
							attachmentSize={announcement.attachmentSize}
						/>
					)}

					<div className="flex justify-end">
						<Button variant="outline" onClick={() => onOpenChange(false)}>
							Fechar
						</Button>
					</div>
				</div>
			)}
		</Modal>
	);
}

/** Resident announcements board (docs/features/07). */
export function AnnouncementsBoard({
	initialId,
}: {
	initialId?: string | null;
}) {
	const { units, selected } = useSelectedUnit();
	const [selectedNotice, setSelectedNotice] = useState<
		ResidentAnnouncement | DetailedAnnouncement | null
	>(null);
	const [deepLinkClosed, setDeepLinkClosed] = useState(false);

	const list = api.announcement.listForResident.useQuery(
		{ unitId: selected?.id ?? "" },
		{ enabled: Boolean(selected) },
	);
	const deepLinked = api.announcement.byId.useQuery(
		{ id: initialId ?? "" },
		{ enabled: Boolean(initialId) },
	);

	const activeModalNotice =
		selectedNotice ??
		(!deepLinkClosed && deepLinked.data ? deepLinked.data : null);

	return (
		<div className="space-y-4">
			<ErrorMessage
				message={errorMessage(
					list.error ?? (initialId ? deepLinked.error : null),
				)}
			/>

			{!selected && !initialId ? (
				<EmptyState
					title={
						units.length > 0
							? "Você não tem unidade neste condomínio"
							: "Nenhuma unidade selecionada"
					}
				>
					{units.length > 0
						? "Escolha no menu um condomínio onde você possui unidade para ver os avisos."
						: undefined}
				</EmptyState>
			) : !selected && initialId && deepLinked.isLoading ? (
				<Loading />
			) : !selected ? (
				<EmptyState title="Aviso aberto pelo link">
					Clique abaixo caso tenha fechado a janela para abrir novamente.
				</EmptyState>
			) : list.isLoading ? (
				<Loading />
			) : !list.data ? null : list.data.length === 0 ? (
				<EmptyState title="Nenhum aviso no mural">
					Quando o síndico ou a administradora publicar comunicados para a sua
					unidade, eles aparecem aqui.
				</EmptyState>
			) : (
				<ul className="space-y-3">
					{list.data.map((a) => {
						const unread = !a.readAt;
						const preview = stripRichText(a.body);
						const audience = audienceSummary(a.targetBlocks, a.targetUnitIds);
						return (
							<li key={a.id}>
								<button
									type="button"
									onClick={() => {
										setDeepLinkClosed(true);
										setSelectedNotice(a);
									}}
									className="w-full rounded-xl border bg-card p-4 text-left shadow-xs transition-colors hover:bg-muted/40"
								>
									<div className="flex flex-wrap items-start justify-between gap-2">
										<div className="min-w-0 flex-1 space-y-1">
											<div className="flex flex-wrap items-center gap-2">
												{unread && (
													<span
														className="size-2.5 shrink-0 rounded-full bg-primary"
														aria-label="Não lido"
													/>
												)}
												<PriorityBadge priority={a.priority} />
												{a.pinned && (
													<Badge tone="info">
														<Pin className="size-3" aria-hidden /> Fixado
													</Badge>
												)}
												{audience !== "Todo o condomínio" && (
													<Badge tone="neutral">{audience}</Badge>
												)}
											</div>
											<h2
												className={
													unread
														? "font-semibold text-base"
														: "font-medium text-base"
												}
											>
												{a.title}
											</h2>
										</div>
										<time
											dateTime={new Date(a.publishAt).toISOString()}
											className="shrink-0 text-muted-foreground text-xs"
										>
											{formatAnnouncementDateTime(a.publishAt)}
										</time>
									</div>

									<p className="mt-2 line-clamp-3 whitespace-pre-line text-muted-foreground text-sm">
										{preview}
									</p>

									<div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-muted-foreground text-xs">
										<span>
											{a.authorName ? `Por ${a.authorName}` : ""}
											{a.hasAttachment && (
												<span className="ml-2 inline-flex items-center gap-1 font-medium text-foreground">
													<Paperclip className="size-3" aria-hidden /> Anexo
												</span>
											)}
										</span>
										<span className="font-medium text-foreground">
											{unread ? "Ler aviso" : "Lido"}
										</span>
									</div>
								</button>
							</li>
						);
					})}
				</ul>
			)}

			<AnnouncementDetailModal
				announcement={activeModalNotice}
				open={activeModalNotice !== null}
				onOpenChange={(open) => {
					if (!open) {
						setSelectedNotice(null);
						setDeepLinkClosed(true);
					}
				}}
			/>
		</div>
	);
}

/** Compact resident home card showing pinned/recent announcements for the selected unit. */
export function HomeAnnouncementsCard() {
	const { selected } = useSelectedUnit();
	const [opened, setOpened] = useState<ResidentAnnouncement | null>(null);
	const list = api.announcement.listForResident.useQuery(
		{ unitId: selected?.id ?? "" },
		{ enabled: Boolean(selected) },
	);

	if (!selected || list.isLoading || !list.data || list.data.length === 0) {
		return null;
	}

	const top = list.data.slice(0, 3);
	const unreadCount = list.data.filter((a) => !a.readAt).length;

	return (
		<section className="space-y-3">
			<div className="flex items-center justify-between">
				<h2 className="flex items-center gap-2 font-semibold text-lg">
					<Megaphone className="size-4" aria-hidden />
					Mural de avisos
					{unreadCount > 0 && <Badge tone="info">{unreadCount} novo(s)</Badge>}
				</h2>
				<a
					href="/painel/avisos"
					className="inline-flex items-center gap-1 font-medium text-sm hover:underline"
				>
					Ver todos <ArrowRight className="size-4" aria-hidden />
				</a>
			</div>

			<ul className="divide-y overflow-hidden rounded-xl border bg-card shadow-xs">
				{top.map((a) => {
					const unread = !a.readAt;
					return (
						<li key={a.id}>
							<button
								type="button"
								onClick={() => setOpened(a)}
								className="flex w-full items-start justify-between gap-3 p-4 text-left transition-colors hover:bg-muted/40"
							>
								<div className="min-w-0 flex-1 space-y-1">
									<div className="flex flex-wrap items-center gap-2">
										{unread && (
											<span
												className="size-2 shrink-0 rounded-full bg-primary"
												aria-label="Não lido"
											/>
										)}
										<PriorityBadge priority={a.priority} />
										{a.pinned && (
											<Pin
												className="size-3.5 text-muted-foreground"
												aria-label="Fixado"
											/>
										)}
										<span
											className={
												unread ? "font-semibold text-sm" : "font-medium text-sm"
											}
										>
											{a.title}
										</span>
									</div>
									<p className="line-clamp-1 text-muted-foreground text-xs">
										{stripRichText(a.body)}
									</p>
								</div>
								<time
									dateTime={new Date(a.publishAt).toISOString()}
									className="shrink-0 text-muted-foreground text-xs"
								>
									{formatAnnouncementDateTime(a.publishAt)}
								</time>
							</button>
						</li>
					);
				})}
			</ul>

			<AnnouncementDetailModal
				announcement={opened}
				open={opened !== null}
				onOpenChange={(open) => {
					if (!open) setOpened(null);
				}}
			/>
		</section>
	);
}
