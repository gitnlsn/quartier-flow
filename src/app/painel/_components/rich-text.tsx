"use client";

import { cn } from "cn";
import {
	Bold,
	Eye,
	Italic,
	Link2,
	List,
	ListOrdered,
	Pencil,
} from "lucide-react";
import { Fragment, type ReactNode, useRef, useState } from "react";

import { Button } from "~/components/ui/button";

/**
 * Lightweight, XSS-safe rich text renderer and editor toolbar for announcements
 * (docs/features/07). Supports headings, bold, italic, bullet/numbered lists,
 * and http/https links using pure React elements.
 */

const INLINE_RE =
	/(\[[^\]]+\]\(https?:\/\/[^\s)]+\)|\*\*[^*\n]+\*\*|\*[^*\n]+\*|https?:\/\/[^\s<]+[^<.,:;"')\]\s])/g;

function renderInline(line: string, keyPrefix: string): ReactNode[] {
	const parts: ReactNode[] = [];
	let last = 0;
	let match: RegExpExecArray | null;
	const re = new RegExp(INLINE_RE.source, "g");
	// biome-ignore lint/suspicious/noAssignInExpressions: standard regex exec loop
	while ((match = re.exec(line)) !== null) {
		if (match.index > last) {
			parts.push(line.slice(last, match.index));
		}
		const token = match[0];
		const key = `${keyPrefix}-${match.index}`;
		if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
			parts.push(<strong key={key}>{token.slice(2, -2)}</strong>);
		} else if (
			token.startsWith("*") &&
			token.endsWith("*") &&
			token.length > 2
		) {
			parts.push(<em key={key}>{token.slice(1, -1)}</em>);
		} else if (token.startsWith("[")) {
			const linkMatch = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(token);
			if (linkMatch?.[1] && linkMatch[2]) {
				parts.push(
					<a
						key={key}
						href={linkMatch[2]}
						target="_blank"
						rel="noreferrer"
						className="font-medium underline underline-offset-2 hover:text-primary"
					>
						{linkMatch[1]}
					</a>,
				);
			} else {
				parts.push(token);
			}
		} else if (token.startsWith("http://") || token.startsWith("https://")) {
			parts.push(
				<a
					key={key}
					href={token}
					target="_blank"
					rel="noreferrer"
					className="break-all font-medium underline underline-offset-2 hover:text-primary"
				>
					{token}
				</a>,
			);
		} else {
			parts.push(token);
		}
		last = match.index + token.length;
	}
	if (last < line.length) {
		parts.push(line.slice(last));
	}
	return parts;
}

export function RichText({
	text,
	className,
}: {
	text: string;
	className?: string;
}) {
	const lines = text.replace(/\r\n/g, "\n").split("\n");
	const blocks: ReactNode[] = [];
	let i = 0;

	while (i < lines.length) {
		const line = lines[i] ?? "";
		const trimmed = line.trim();
		if (!trimmed) {
			i += 1;
			continue;
		}

		if (/^#{1,3}\s+/.test(trimmed)) {
			const heading = trimmed.replace(/^#{1,3}\s+/, "");
			blocks.push(
				<h4 key={`h-${i}`} className="font-semibold text-base">
					{renderInline(heading, `h-${i}`)}
				</h4>,
			);
			i += 1;
			continue;
		}

		if (/^[-*]\s+/.test(trimmed)) {
			const items: string[] = [];
			const start = i;
			while (i < lines.length && /^[-*]\s+/.test((lines[i] ?? "").trim())) {
				items.push((lines[i] ?? "").trim().replace(/^[-*]\s+/, ""));
				i += 1;
			}
			blocks.push(
				<ul key={`ul-${start}`} className="list-disc space-y-1 pl-5">
					{items.map((item, idx) => (
						<li key={`${start}-${idx}`}>
							{renderInline(item, `ul-${start}-${idx}`)}
						</li>
					))}
				</ul>,
			);
			continue;
		}

		if (/^\d+\.\s+/.test(trimmed)) {
			const items: string[] = [];
			const start = i;
			while (i < lines.length && /^\d+\.\s+/.test((lines[i] ?? "").trim())) {
				items.push((lines[i] ?? "").trim().replace(/^\d+\.\s+/, ""));
				i += 1;
			}
			blocks.push(
				<ol key={`ol-${start}`} className="list-decimal space-y-1 pl-5">
					{items.map((item, idx) => (
						<li key={`${start}-${idx}`}>
							{renderInline(item, `ol-${start}-${idx}`)}
						</li>
					))}
				</ol>,
			);
			continue;
		}

		const paraLines: string[] = [];
		const start = i;
		while (i < lines.length) {
			const current = (lines[i] ?? "").trim();
			if (
				!current ||
				/^#{1,3}\s+/.test(current) ||
				/^[-*]\s+/.test(current) ||
				/^\d+\.\s+/.test(current)
			) {
				break;
			}
			paraLines.push(lines[i] ?? "");
			i += 1;
		}
		blocks.push(
			<p key={`p-${start}`} className="leading-relaxed">
				{paraLines.map((pLine, idx) => (
					<Fragment key={`${start}-${idx}`}>
						{idx > 0 && <br />}
						{renderInline(pLine, `p-${start}-${idx}`)}
					</Fragment>
				))}
			</p>,
		);
	}

	return <div className={cn("space-y-3 text-sm", className)}>{blocks}</div>;
}

const TEXTAREA_CLASS =
	"w-full rounded-b-md border border-t-0 border-input bg-background px-3 py-2.5 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50";

export function RichTextEditor({
	id,
	value,
	onChange,
	maxLength = 8000,
	placeholder,
	error,
}: {
	id?: string;
	value: string;
	onChange: (value: string) => void;
	maxLength?: number;
	placeholder?: string;
	error?: string;
}) {
	const ref = useRef<HTMLTextAreaElement>(null);
	const [preview, setPreview] = useState(false);

	function wrapSelection(before: string, after: string, fallback: string) {
		const el = ref.current;
		if (!el) {
			onChange(`${value}${before}${fallback}${after}`);
			return;
		}
		const start = el.selectionStart ?? value.length;
		const end = el.selectionEnd ?? value.length;
		const selected = value.slice(start, end) || fallback;
		const next = `${value.slice(0, start)}${before}${selected}${after}${value.slice(end)}`;
		onChange(next.slice(0, maxLength));
		requestAnimationFrame(() => {
			el.focus();
			const cursorStart = start + before.length;
			el.setSelectionRange(cursorStart, cursorStart + selected.length);
		});
	}

	function prefixLine(prefix: string, fallback: string) {
		const el = ref.current;
		if (!el) {
			onChange(
				`${value}${value && !value.endsWith("\n") ? "\n" : ""}${prefix}${fallback}`,
			);
			return;
		}
		const start = el.selectionStart ?? value.length;
		const lineStart = value.lastIndexOf("\n", start - 1) + 1;
		const lineEndRaw = value.indexOf("\n", start);
		const lineEnd = lineEndRaw === -1 ? value.length : lineEndRaw;
		const line = value.slice(lineStart, lineEnd);
		const inserted = line ? `${prefix}${line}` : `${prefix}${fallback}`;
		const next = `${value.slice(0, lineStart)}${inserted}${value.slice(lineEnd)}`;
		onChange(next.slice(0, maxLength));
		requestAnimationFrame(() => {
			el.focus();
		});
	}

	return (
		<div className="space-y-1.5">
			<div className="flex flex-wrap items-center justify-between gap-1 rounded-t-md border border-input bg-muted/40 px-2 py-1.5">
				<div className="flex flex-wrap items-center gap-1">
					<Button
						type="button"
						variant="ghost"
						size="sm"
						disabled={preview}
						onClick={() => wrapSelection("**", "**", "texto em negrito")}
						title="Negrito"
						aria-label="Negrito"
					>
						<Bold className="size-4" aria-hidden />
					</Button>
					<Button
						type="button"
						variant="ghost"
						size="sm"
						disabled={preview}
						onClick={() => wrapSelection("*", "*", "texto em itálico")}
						title="Itálico"
						aria-label="Itálico"
					>
						<Italic className="size-4" aria-hidden />
					</Button>
					<Button
						type="button"
						variant="ghost"
						size="sm"
						disabled={preview}
						onClick={() => prefixLine("- ", "Item da lista")}
						title="Lista com marcadores"
						aria-label="Lista com marcadores"
					>
						<List className="size-4" aria-hidden />
					</Button>
					<Button
						type="button"
						variant="ghost"
						size="sm"
						disabled={preview}
						onClick={() => prefixLine("1. ", "Item numerado")}
						title="Lista numerada"
						aria-label="Lista numerada"
					>
						<ListOrdered className="size-4" aria-hidden />
					</Button>
					<Button
						type="button"
						variant="ghost"
						size="sm"
						disabled={preview}
						onClick={() => wrapSelection("[", "](https://)", "texto do link")}
						title="Link"
						aria-label="Inserir link"
					>
						<Link2 className="size-4" aria-hidden />
					</Button>
				</div>
				<Button
					type="button"
					variant="ghost"
					size="sm"
					onClick={() => setPreview((v) => !v)}
				>
					{preview ? (
						<>
							<Pencil className="size-3.5" aria-hidden /> Editar
						</>
					) : (
						<>
							<Eye className="size-3.5" aria-hidden /> Visualizar
						</>
					)}
				</Button>
			</div>

			{preview ? (
				<div className="min-h-40 rounded-b-md border border-input border-t-0 bg-background p-3">
					{value.trim() ? (
						<RichText text={value} />
					) : (
						<p className="text-muted-foreground text-sm">Nada escrito ainda.</p>
					)}
				</div>
			) : (
				<textarea
					ref={ref}
					id={id}
					value={value}
					rows={7}
					maxLength={maxLength}
					placeholder={placeholder}
					onChange={(e) => onChange(e.target.value)}
					className={TEXTAREA_CLASS}
				/>
			)}
			{error && (
				<span role="alert" className="block text-destructive text-sm">
					{error}
				</span>
			)}
		</div>
	);
}
