'use strict'

const fs = require('node:fs')
const ospath = require('node:path')

const PARTIAL_PATH = 'partials/search-scripts.hbs'
// the main content element of the Antora default UI and UIs derived from it
const ARTICLE_RX = /<article\b[^>]*\bclass="[^"]*\bdoc\b[^"]*"[^>]*>/

// playbook keys (snake_case in YAML) and the env variables that pass them to the search-scripts partial
const UI_OPTIONS = {
  excerptLength: 'SITE_SEARCH_EXCERPT_LENGTH',
  excerptLines: 'SITE_SEARCH_EXCERPT_LINES',
  maxSubResults: 'SITE_SEARCH_MAX_SUB_RESULTS',
}

// The filter pane shows the names of the filters as they are stored in the index, so they are localized by renaming them.
// latestVersionName is the additional value of the version filter if the latest_version_filter option is set, the
// search-scripts partial selects it on pages that are not indexed themselves.
const NAME_OPTIONS = {
  componentFilterName: ['SITE_SEARCH_COMPONENT_FILTER_NAME', 'Component'],
  versionFilterName: ['SITE_SEARCH_VERSION_FILTER_NAME', 'Version'],
  latestVersionName: ['SITE_SEARCH_LATEST_VERSION_NAME', 'latest'],
}

// no default for the parameter: Antora only passes the config to a register function that declares a parameter (length > 0)
module.exports.register = function ({ config }) {
  const logger = this.getLogger('antora-pagefind-extension')
  const uiEnv = {}
  for (const [name, envName] of Object.entries(UI_OPTIONS)) {
    const value = config[name]
    if (value == null) continue
    if (!Number.isInteger(value) || value < 1) throw new Error(`${name} must be a positive integer, got: ${value}`)
    uiEnv[envName] = value
  }
  const names = {}
  for (const [name, [envName, fallback]] of Object.entries(NAME_OPTIONS)) {
    const value = config[name] ?? fallback
    // the characters are part of the syntax of the data-pagefind-filter attribute
    if (typeof value !== 'string' || !value.trim() || /[[\]:,]/.test(value)) {
      throw new Error(`${name} must be a non-empty string without any of [ ] : , got: ${value}`)
    }
    uiEnv[envName] = names[name] = value
  }
  const { language } = config
  if (language != null) {
    if (typeof language !== 'string' || !/^[A-Za-z0-9-]+$/.test(language)) throw new Error(`language must be a language tag such as de or pt-BR, got: ${language}`)
    uiEnv.SITE_SEARCH_LANGUAGE = language
  }
  // passed to Pagefind as is, the partial only ever uses it as the value of an HTML attribute
  if (config.shortcut != null) uiEnv.SITE_SEARCH_SHORTCUT = config.shortcut

  const { latestVersionFilter = false, currentPageFilter = true } = config
  for (const [name, value] of Object.entries({ latestVersionFilter, currentPageFilter })) {
    if (typeof value !== 'boolean') throw new Error(`${name} must be true or false, got: ${value}`)
  }
  // playbook.env is process.env, which would turn false into the truthy string 'false'
  if (currentPageFilter) uiEnv.SITE_SEARCH_CURRENT_PAGE_FILTER = 'true'

  // same contract as @antora/lunr-extension: the UI renders its search box if a provider is set
  this.on('uiLoaded', ({ playbook, uiCatalog }) => {
    Object.assign(playbook.env, { SITE_SEARCH_PROVIDER: 'pagefind' }, uiEnv)
    if (uiCatalog.findByType('partial').some(({ path }) => path === PARTIAL_PATH)) return
    uiCatalog.addFile({
      contents: fs.readFileSync(ospath.join(__dirname, '../data', PARTIAL_PATH)),
      path: PARTIAL_PATH,
      stem: 'search-scripts',
      type: 'partial',
    })
  })

  this.on('beforePublish', async ({ playbook, contentCatalog, siteCatalog }) => {
    for (const name of ['SITE_SEARCH_PROVIDER', ...Object.keys(uiEnv)]) delete playbook.env[name]
    const pagefind = await import('pagefind') // ESM-only
    try {
      const { index } = check(await pagefind.createIndex(language ? { forceLanguage: language } : {}))
      const pages = contentCatalog.getPages((it) => it.out && it.asciidoc?.attributes?.noindex == null)
      const filtersByPage = new Map(pages.map((page) => [page, filtersOf(page, contentCatalog, names)]))
      const values = {}
      for (const filters of filtersByPage.values()) {
        for (const [name, value] of Object.entries(filters)) (values[name] ??= new Set()).add(value)
      }
      let count = 0
      for (const [page, filters] of filtersByPage) {
        // a filter with a single value cannot narrow the results, so it would only clutter the UI
        const content = tagContent(
          page,
          Object.entries(filters).filter(([name]) => values[name].size > 1),
          latestVersionFilter &&
            values[names.versionFilterName]?.size > 1 &&
            contentCatalog.getComponent(page.src.component)?.latest?.version === page.src.version &&
            [names.versionFilterName, names.latestVersionName]
        )
        if (!content) continue
        check(await index.addHTMLFile({ url: page.pub.url, content }))
        count++
      }
      const { files } = check(await index.getFiles())
      for (const { path, content } of files) {
        siteCatalog.addFile({
          contents: Buffer.from(content),
          out: { path: `pagefind/${path}` },
          pub: { url: `/pagefind/${path}` },
        })
      }
      logger.info('Indexed %d pages', count)
    } finally {
      await pagefind.close()
    }
  })
}

function filtersOf ({ src: { component, version } }, contentCatalog, { componentFilterName, versionFilterName }) {
  const filters = { [componentFilterName]: contentCatalog.getComponent(component)?.title || component }
  // an unversioned component has nothing to filter by
  if (version) filters[versionFilterName] = contentCatalog.getComponentVersion(component, version)?.displayVersion || version
  return filters
}

/**
 * Restricts indexing to the main content of the page, tags it with the given filters, and appends
 * their values to the title of the page so that search results show where a page belongs.
 * A page of the latest version of its component, which includes unversioned ones, is also found by the given
 * latest filter, a pair of name and value.
 * Returns undefined if the page has no main content.
 */
function tagContent (page, filters, latest) {
  let markers = filters
    .concat(latest ? [latest] : [])
    .map(([name, value]) => `<span data-pagefind-filter="${escapeAttr(name)}[data-value]" data-value="${escapeAttr(value)}"></span>`)
    .join('')
  const doctitle = page.asciidoc?.doctitle
  if (doctitle && filters.length) {
    // the doctitle is HTML, so it is already escaped apart from quotes once its tags are removed
    const title = doctitle.replace(/<[^>]*>/g, '').replace(/"/g, '&quot;')
    const suffix = escapeAttr(filters.map(([, value]) => value).join(' '))
    markers += `<span data-pagefind-meta="title[data-value]" data-value="${title} — ${suffix}"></span>`
  }
  let found
  const html = page.contents.toString().replace(ARTICLE_RX, (tag) => {
    found = true
    return `${tag.slice(0, -1)} data-pagefind-body>${markers}`
  })
  return found ? html : undefined
}

function escapeAttr (value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
}

function check (result) {
  if (result.errors.length) throw new Error(`Pagefind failed: ${result.errors.join('; ')}`)
  return result
}
