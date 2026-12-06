# eventsl.ink

Applications can use the `eventsl.ink` service to create links that open in compatible applications. This allows users to share events across different platforms while maintaining a consistent experience.

```mermaid
graph LR
	A([Application A])
	B([Application B])
	C([Application C])
	Redirector(eventsl.ink)

	Redirector -.-> A
	Redirector -.-> B
	Redirector -->|Preferred App| C

	A -->|Share link| Redirector
```

## Link Format

The links are path-based with query parameters for intent parsing. The base URL is `https://eventsl.ink`.

- Show an event: `/event` or `/e`

Search parameters for event links:

- One of the following:
  - `at`: an AT Protocol event record URI
  - `url`: an HTTP URL pointing to a JSON event payload

Optional, affecting how the event summary and metadata are rendered:

- `language` (or `lang`): a BCP 47 tag, defaulting to the request's `Accept-Language`
- `timezone` (or `tz`): an IANA zone, defaulting to the most common zone across the
  event's occurrences, then UTC

Examples:

- https://eventsl.ink/e?at=at://did:plc:example/community.lexicon.calendar.event/3kxyz
- https://eventsl.ink/event?url=https://deniz.blue/events-data/events/2026/foss/fosdem26.json

- Show an index: `/index`

Search parameters for index links:

- `url`: an HTTP URL pointing to an Open Evnt Index

Example:

- https://eventsl.ink/index?url=https://deniz.blue/events-data/index.json

- Calendar file of an event: `/e.ics` (or `/event.ics`), with the same search parameters as `/e`, plus `language`
- Calendar feed of every event in an index: `/index.ics?url=<index URL>`, also taking `language`. Follows `next`, skips events that fail to load, and stops at 200 events.

- Edit an event: `/edit`

Search parameters for edit links:

- `return`: required, an `https` or `http` address that receives the edited event
- One of `at`, `url` or `data` (the event's JSON), or none of them for a new event
- `state`: optional, handed back unchanged

The picker lists the applications that can edit that kind of event and says where the
changes go. The application then returns to `return` with the result in the URL fragment,
form-encoded:

- Saved: `#event=<event JSON>&state=<state>`
- Cancelled: `#cancelled=true&state=<state>`

When it was opened as a popup, it posts `{ type: "evnt-edit", event, state }` or
`{ type: "evnt-edit", cancelled: true, state }` to its opener instead, with the origin of
`return` as the target origin, and closes.

Example:

- https://eventsl.ink/edit?url=https://deniz.blue/events-data/2025/tr-cosplay/anatolian-legends.evnt.json&return=https://example.org/edited

## Applications

If you have an application or a website that can handle event links, you can make a pull request to add it to the list of applications in `data/applications.json`.

Editors list `edit:` capabilities next to the `event:` ones: `edit:https`,
`edit:at?collection=<collection>`, `edit:data` for inline JSON and `edit:new` for a blank
event. An edit link reaches the application as `?{intent}` with `type=edit`.

If you have an Android application you can also add it to the `assetlinks.json` file.

## Development

The site is a Cloudflare Worker that renders HTML on the server; visitors receive
no JavaScript bundle. Static files under `public/` are served by the assets
binding.

```sh
pnpm install
pnpm dev
```

`pnpm typecheck` runs `tsc`.
