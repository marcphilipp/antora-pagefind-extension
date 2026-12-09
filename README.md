# Antora Pagefind Extension

Adds [Pagefind](https://pagefind.app) search to an [Antora](https://antora.org) site as a drop-in replacement for `@antora/lunr-extension`.

## Usage

Install a [tagged release](https://github.com/marcphilipp/antora-pagefind-extension/tags) into your playbook project:

```console
$ npm install github:marcphilipp/antora-pagefind-extension#<tag>
```

To let npm pick the latest matching tag, use a semver range instead of a tag, for example `#semver:*` for the latest release.

Register it in your playbook:

```yaml
antora:
  extensions:
    - antora-pagefind-extension
```

## Configuration

All keys are optional and default to what Pagefind does:

```yaml
antora:
  extensions:
    - require: antora-pagefind-extension
      excerpt_length: 60 # words per excerpt, Pagefind defaults to 30
      excerpt_lines: 3 # lines shown per excerpt before it is cut off, Pagefind defaults to 1
      max_sub_results: 5 # matching sections shown per page, Pagefind defaults to 3
      latest_version_filter: true # see below, defaults to false
      current_page_filter: false # see below, defaults to true
      language: de # see below, defaults to the language of each page
      component_filter_name: Komponente # defaults to Component
      version_filter_name: Ausgabe # defaults to Version
      latest_version_name: aktuell # defaults to latest
      shortcut: ctrl+shift+f # opens the search, see below, Pagefind defaults to mod+k
```

The `shortcut` is passed as is to the [`shortcut` attribute of Pagefind's modal trigger](https://pagefind.app/docs/components/modal-trigger/), which documents its syntax.
The modifiers must match exactly, so a key that needs Shift on some keyboard layouts, such as `/`, does not work on all of them.

With `latest_version_filter`, the version filter gets an additional `latest` value that matches the pages of the latest version of every component, including unversioned components.
A page that is not indexed itself, such as a `noindex` home page, then searches those pages by default instead of the whole site.

By default, a page searches its own component version.
Set `current_page_filter` to `false` to make every page behave like a page that is not indexed itself: it searches the whole site, or the latest versions if `latest_version_filter` is set.

### Localization

Pagefind ships [translations](https://github.com/Pagefind/pagefind/tree/main/pagefind_ui/translations) of its UI and picks the one that matches the `lang` attribute of the page, which the Antora default UI hardcodes to `en`.
The `language` option overrides it for the search UI and also makes Pagefind index all pages in that language, which affects word stemming.

The names of the two filters and the `latest` value are stored in the index, so they are the same on all pages of the site.
Set `component_filter_name`, `version_filter_name`, and `latest_version_name` to translate them.

Apart from what is stored in the index, the options have no effect if the UI provides its own `search-scripts` partial.

## Excluding pages

As with the Lunr extension, a page that sets the `noindex` attribute in its AsciiDoc header is not indexed.
To exclude a whole component version, set the attribute in its `antora.yml`:

```yaml
asciidoc:
  attributes:
    noindex: '@'
```

## What it does

- Indexes the main content (`<article class="doc">`) of every published page, except pages that set the `noindex` attribute, and publishes the Pagefind bundle to `/pagefind/`.
- Tags every page with its component title and version so that results can be filtered by them. A filter that would have a single value for the whole site is omitted.
- Appends the remaining filter values to the title of every search result, for example "Release Notes — AssertJ Core 3.27".
- Replaces the search box of the UI (`#search-field`) with the search modal of Pagefind's Component UI. Results link to the matching sections of a page.
- Searches the component version of the current page by default, unless `current_page_filter` is `false`. Both filters can be cleared in the modal to search the whole site, and selecting several values of a filter searches all of them. A page that is not indexed itself, such as a `noindex` home page, searches the whole site right away, unless `latest_version_filter` is set.

To use a different search UI, add a `partials/search-scripts.hbs` file to your UI bundle or supplemental UI; the extension then leaves it alone.

## Requirements

- Antora 3
- A UI that follows the conventions of the Antora default UI: it renders an element with the ID `search-field` and includes the `search-scripts` partial if `env.SITE_SEARCH_PROVIDER` is set.
- The site must be served via HTTP, see below.

## Local preview

Unlike Lunr, which embeds its index in a script, Pagefind fetches its index on demand, so search does not work if the site is opened from the file system via a `file://` URL.
To preview the site locally, serve the output directory with any static HTTP server, for example [http-server](https://www.npmjs.com/package/http-server):

```console
$ npx http-server build/site -a localhost -c-1 --port 8080
```

Then open <http://localhost:8080>.
The `-c-1` option disables caching so that a rebuilt site shows up on reload.

To make this part of your playbook project, install http-server as a dev dependency:

```console
$ npm install --save-dev http-server
```

Then add a script to your `package.json`:

```json
{
  "scripts": {
    "serve": "http-server build/site -a localhost -c-1 --port 8080"
  }
}
```

Now `npm run serve` serves the site.

## Development

```console
$ npm install
$ npm test
```
