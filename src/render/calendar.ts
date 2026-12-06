import type { CalendarLink } from "../lib/calendar-links.ts";
import { escapeHtml } from "./escape.ts";

export interface CalendarLinks {
	snapshot: CalendarLink[];
	subscribe: CalendarLink[];
	copyUrl: string;
}

const externalIcon = `<svg class="external" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><path d="M5 2.5H2.5v7h7V7M7 2.5h2.5V5M9.5 2.5 5.5 6.5"/></svg>`;

const renderLink = (link: CalendarLink): string =>
	`<a class="button button--quiet" href="${escapeHtml(link.url)}"${
		link.external ? ` target="_blank" rel="noopener noreferrer"` : ""
	}>${escapeHtml(link.label)}${link.external ? externalIcon : ""}</a>`;

const renderGroup = (title: string, note: string, buttons: string[]): string => `
			<section>
				<h2 class="section-title">${title}</h2>
				<p class="section-note">${note}</p>
				<div class="button-row">${buttons.join("")}</div>
			</section>
`;

const renderCopy = (url: string): string =>
	`<button type="button" class="button button--quiet copy" data-copy="${escapeHtml(url)}"><span>Copy link</span><span class="copy__done" aria-hidden="true">Copied</span></button>`;

const copyScript = `<script>document.addEventListener("click",function(e){var b=e.target.closest("[data-copy]");if(!b)return;navigator.clipboard.writeText(b.dataset.copy).then(function(){b.setAttribute("data-copied","");setTimeout(function(){b.removeAttribute("data-copied")},1500)})})</script>`;

export const renderCalendarLinks = ({ snapshot, subscribe, copyUrl }: CalendarLinks): string =>
	(snapshot.length
		? renderGroup("Add a snapshot", "Won't follow later changes.", snapshot.map(renderLink))
		: "") +
	(subscribe.length
		? renderGroup("Subscribe", "Follows changes, though Google can take hours.", [
				...subscribe.map(renderLink),
				renderCopy(copyUrl),
			]) + `\t\t\t${copyScript}\n`
		: "");
