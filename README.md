Tools for interaction with css

## Adopting stylesheets by layer name

Bundle each component's css in its own named layer, inside `@media not all` so it does not style the main document:

```css
@media not all {
  @layer my-button { :host { display: inline-block; } }
  @layer my-dialog { .backdrop { position: fixed; } }
}
```

(Top-level layers in a bundle loaded with `<link rel="stylesheet" href="components.css" media="not all" />` work too.)

Then adopt the layer's rules in a shadow root (share one repository instance across components, so the stylesheet is shared too):

```ts
import { LayersRepository } from '@enhanced-dom/css'

export const layersRepository = new LayersRepository(document)

// in the component
layersRepository.adoptStylesheet(this.shadowRoot, 'my-button')
```

Caveats:
- only top-level `@layer` blocks (or ones directly inside a top-level `@media not all`) are looked up; `@font-face` and `@import` should stay outside the layers, they do not work in adopted stylesheets / shadow roots
- cross-origin stylesheets need CORS (`crossorigin` attribute + headers), otherwise their rules cannot be read
- prefer absolute `url()`s, relative ones may resolve against the document instead of the css file
