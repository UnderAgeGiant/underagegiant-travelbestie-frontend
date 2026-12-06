import { Directive, ElementRef, effect, inject, input, output, Renderer2 } from '@angular/core';
import { sizedImageUrl } from '../../core/utils/sized-image-url.util';

const WIKIMEDIA_RE = /^https:\/\/(upload|thumb)\.wikimedia\.org\//;

/**
 * Sizes an attraction photo to the Wikimedia thumb width. With `tbAttImgProxy`, a Wikimedia photo is
 * served through Vercel Image Optimization (`/_vercel/image`, cached WebP; `vercel.json` `images`).
 * On each error it steps down the chain: proxied → sized → original url. `tbAttImgFailed` fires only
 * when nothing is left, so the host can show its placeholder. Past the Hobby quota the proxy returns
 * 402, which lands on the plain sized url.
 */
@Directive({
  selector: 'img[tbAttImg]',
  standalone: true,
  host: { '(error)': 'onError()' },
})
export class AttractionImgDirective {
  readonly tbAttImg = input<string | null | undefined>(null);
  readonly tbAttImgWidth = input<500 | 960>(500);
  /** Landing surfaces only: keep unique transformations (and the Vercel quota) low. */
  readonly tbAttImgProxy = input(false);
  readonly tbAttImgFailed = output<void>();

  private readonly el = inject<ElementRef<HTMLImageElement>>(ElementRef);
  private readonly renderer = inject(Renderer2);
  private chain: string[] = [];

  constructor() {
    effect(() => {
      const url = this.tbAttImg();
      if (!url) {
        this.chain = [];
        this.renderer.removeAttribute(this.el.nativeElement, 'src');
        return;
      }
      const width = this.tbAttImgWidth();
      // Wikimedia only: other hosts (Unsplash covers at w=1920) keep the width their url asks for.
      const wiki = WIKIMEDIA_RE.test(url);
      const sized = wiki ? sizedImageUrl(url, width) : url;
      const proxied = this.tbAttImgProxy() && wiki
        ? `/_vercel/image?url=${encodeURIComponent(sized)}&w=${width}&q=70`
        : sized;
      this.chain = [...new Set([proxied, sized, url])];
      this.renderer.setAttribute(this.el.nativeElement, 'src', this.chain[0]);
    });
  }

  onError(): void {
    if (!this.chain.length) return;
    if (this.chain.length > 1) {
      this.chain.shift();
      this.renderer.setAttribute(this.el.nativeElement, 'src', this.chain[0]);
      return;
    }
    this.chain = [];
    this.tbAttImgFailed.emit();
  }
}
