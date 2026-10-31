import type { Redirectable } from "../utils/instance-list.ts";
import { renderApplicationCards } from "./card.ts";
import { escapeHtml } from "./escape.ts";
import { renderEvent } from "./picker.ts";

export interface EditPickerOptions {
	name: string | null;
	details: string[];
	banner: { url: string; alt?: string } | null;
	isNewEvent: boolean;
	returnHost: string | null;
	redirectables: Redirectable[];
}

export const renderEditPicker = (options: EditPickerOptions): string => {
	if (!options.returnHost) return `<p class="empty">This edit link has no return address.</p>`;

	const heading = options.isNewEvent ? "Create with" : "Edit with";
	return `
			${options.name ? renderEvent(options) : ""}

			<section>
				${options.name ? `<h2 class="section-title">${heading}</h2>` : `<h1 class="section-title">${heading}</h1>`}
				${
					options.redirectables.length
						? renderApplicationCards(options.redirectables)
						: `<p class="empty">No app can edit this event.</p>`
				}
				<p class="note">Saved changes go back to ${escapeHtml(options.returnHost)}.</p>
			</section>
`;
};
