import { UnknownStylesheetEvent } from './stylesheets.repository'

export interface ILayersRepository {
  getStylesheet(layerName: string, strict?: boolean): CSSStyleSheet
  adoptStylesheet(target: ShadowRoot | Document, layerName: string, strict?: boolean): CSSStyleSheet
  disconnect(): void
}

interface ILayerEntry {
  sources: CSSLayerBlockRule[]
  stylesheet: CSSStyleSheet
}

const isSameSources = (a: CSSLayerBlockRule[], b: CSSLayerBlockRule[]) => a.length === b.length && a.every((rule, i) => rule === b[i])

/**
 * No-op for an undefined stylesheet (see `layersRepository`), so components need no environment checks.
 */
export const adoptStylesheet = (target: ShadowRoot | Document, stylesheet: CSSStyleSheet | undefined) => {
  if (stylesheet && !target.adoptedStyleSheets.includes(stylesheet)) {
    target.adoptedStyleSheets = [...target.adoptedStyleSheets, stylesheet]
  }
}

/**
 * Exposes top-level `@layer <name> { ... }` blocks from the document's stylesheets as constructed (adoptable) stylesheets.
 * The returned stylesheet instance is stable per layer name and is re-synced whenever a <link>/<style> finishes loading,
 * so roots which already adopted it pick up late-loaded or hot-replaced css.
 */
export class LayersRepository implements ILayersRepository {
  static eventEmitterType = '@enhanced-dom/layersRepository'
  private _document: Document
  private _name: string
  private _entries = new Map<string, ILayerEntry>()

  constructor(document: Document, name = 'Unknown') {
    this._document = document
    this._name = name
    // load does not bubble, hence the capture phase
    this._document.addEventListener('load', this._handleLoad, true)
  }

  private _handleLoad = (event: Event) => {
    if (event.target instanceof HTMLLinkElement || event.target instanceof HTMLStyleElement) {
      this._entries.forEach((_entry, layerName) => this._sync(layerName))
    }
  }

  private _findLayerBlocks(layerName: string) {
    return Array.from(this._document.styleSheets).flatMap((stylesheet) => {
      let rules: CSSRule[]
      try {
        rules = Array.from(stylesheet.cssRules)
      } catch {
        // cross-origin stylesheets served without CORS are not readable
        return []
      }
      // `@media not all` lets a bundle carry layers without styling the document itself
      const candidates = rules.flatMap((rule) =>
        rule instanceof CSSMediaRule && rule.media.mediaText === 'not all' ? Array.from(rule.cssRules) : [rule],
      )
      // same-named layer blocks merge in css, so all of them are collected
      return candidates.filter((rule): rule is CSSLayerBlockRule => rule instanceof CSSLayerBlockRule && rule.name === layerName)
    })
  }

  private _sync(layerName: string) {
    const sources = this._findLayerBlocks(layerName)
    const entry = this._entries.get(layerName)
    if (entry && (isSameSources(entry.sources, sources) || !sources.length)) {
      // keep the last known css while a replaced <link> is swapped out
      return { stylesheet: entry.stylesheet, found: !!sources.length || !!entry.sources.length }
    }
    // baseURL is fixed at construction: relative url()s resolve against the document if the layer was requested before it loaded
    const stylesheet = entry?.stylesheet ?? new CSSStyleSheet({ baseURL: sources[0]?.parentStyleSheet?.href ?? undefined })
    // the layer wrapper itself is dropped, otherwise its rules would lose to unlayered rules inside the adopting root
    stylesheet.replaceSync(
      sources
        .flatMap((source) => Array.from(source.cssRules))
        .map((rule) => rule.cssText)
        .join('\n'),
    )
    this._entries.set(layerName, { sources, stylesheet })
    return { stylesheet, found: !!sources.length }
  }

  /**
   * Returns an empty stylesheet if the layer is not (yet) available; it gets filled once a stylesheet containing the layer loads.
   */
  public getStylesheet(layerName: string, strict = true) {
    const { stylesheet, found } = this._sync(layerName)
    if (!found && strict) {
      this._document.dispatchEvent(
        new UnknownStylesheetEvent(layerName, { emitter: { type: LayersRepository.eventEmitterType, id: this._name } }),
      )
    }
    return stylesheet
  }

  public adoptStylesheet(target: ShadowRoot | Document, layerName: string, strict = true) {
    const stylesheet = this.getStylesheet(layerName, strict)
    adoptStylesheet(target, stylesheet)
    return stylesheet
  }

  public disconnect() {
    this._document.removeEventListener('load', this._handleLoad, true)
  }
}

const supportsAdoptedStylesheets =
  typeof document !== 'undefined' && typeof CSSStyleSheet !== 'undefined' && 'replaceSync' in CSSStyleSheet.prototype

/**
 * Shared by all components, so a layer's stylesheet is shared too.
 * Undefined where stylesheets cannot be adopted (node, ssr, jsdom), so importing it never touches a missing dom.
 */
export const layersRepository = supportsAdoptedStylesheets ? new LayersRepository(document, '@enhanced-dom/css') : undefined
