import {
  Component, inject, signal, output, input, effect, OnDestroy,
  ChangeDetectionStrategy
} from '@angular/core';
import { firstValueFrom, map } from 'rxjs';
import { ApiService } from '../../core/api/api.service';
import { KarmaService } from '../../core/karma/karma.service';
import { KarmaPackage } from '../../core/models/karma-purchase.model';
import { PlatformService } from '../../core/platform/platform.service';
import { appPaymentsNotice } from '../../core/platform/app-copy';
import { environment } from '../../../environments/environment';

@Component({
  selector: 'app-buy-karma-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <div class="modal-backdrop">
      <div class="modal" style="max-width:460px;display:flex;flex-direction:column;max-height:90vh">

        <!-- Header (flex-shrink:0 keeps it pinned while body scrolls) -->
        <div class="modal-head"
             style="background:linear-gradient(135deg,var(--lav),var(--peach));flex-shrink:0">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px">
            <div>
              <div class="modal-title" i18n="@@buyKarma.title">Comprar Tokens ✨</div>
              @if (!isNative) {
                <div class="modal-sub" i18n="@@buyKarma.subtitle">Elige un paquete y completa el pago</div>
              }
            </div>
            <button
              (click)="closed.emit()"
              style="flex-shrink:0;width:28px;height:28px;border-radius:50%;background:oklch(0% 0 0/.15);border:none;cursor:pointer;display:flex;align-items:center;justify-content:center;font-size:14px;color:#fff;line-height:1;transition:background .12s"
              i18n-aria-label="@@buyKarma.closeAriaLabel"
              aria-label="Cerrar">
              ✕
            </button>
          </div>
        </div>

        <div class="modal-body" style="overflow-y:auto;flex:1;scroll-behavior:smooth">
          @if (isNative) {
            <p style="margin:0;font-size:14px;line-height:1.55;color:var(--t2);text-align:center">{{ paymentsNotice }}</p>
          } @else {

          <!-- State A: Loading packages -->
          @if (loading()) {
            <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;padding:32px 16px;gap:12px">
              <div style="width:36px;height:36px;border-radius:50%;border:3px solid var(--lav);border-top-color:var(--lav-d);animation:spin .7s linear infinite"></div>
              <div style="font-size:12px;color:var(--t3)" i18n="@@buyKarma.loading">Cargando paquetes…</div>
            </div>
          }

          <!-- State C+D: Processing payment (covers createOrder + captureOrder wait) -->
          @if (paying()) {
            <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;padding:40px 16px;gap:14px">
              <div style="width:44px;height:44px;border-radius:50%;border:4px solid var(--lav);border-top-color:var(--lav-d);animation:spin .7s linear infinite"></div>
              <div style="font-size:13px;font-weight:600;color:var(--t2)" i18n="@@buyKarma.processingPayment">Procesando pago…</div>
              <div style="font-size:11px;color:var(--t3)" i18n="@@buyKarma.doNotClose">No cierres esta ventana</div>
            </div>
          }

          <!-- MercadoPago post-redirect confirmation (webhook is still processing) -->
          @if (step() === 'mp-confirm') {
            <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;padding:40px 16px;gap:14px">
              <div style="width:44px;height:44px;border-radius:50%;border:4px solid var(--lav);border-top-color:var(--lav-d);animation:spin .7s linear infinite"></div>
              <div style="font-size:13px;font-weight:600;color:var(--t2)" i18n="@@buyKarma.mpConfirming">Confirmando tu pago…</div>
              <div style="font-size:11px;color:var(--t3)" i18n="@@buyKarma.mpConfirmingHint">Esto puede tardar unos segundos</div>
            </div>
          }

          @if (!paying()) {
            <!-- Package selector -->
            @if (!loading() && step() === 'select') {
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:16px">
                @for (pkg of packages(); track pkg.id) {
                  <button
                    (click)="selectPackage(pkg)"
                    [style]="selected()?.id === pkg.id
                      ? 'border:2.5px solid var(--lav-d);background:var(--lav)'
                      : 'border:1.5px solid var(--border);background:#fff'"
                    style="border-radius:12px;padding:14px 10px;cursor:pointer;text-align:center;transition:all .12s">
                    <div style="font-size:22px">✨</div>
                    <div style="font-size:16px;font-weight:700;color:var(--t1);margin-top:4px">{{ pkg.karma }}</div>
                    <div style="font-size:11px;color:var(--t3);font-weight:500" i18n="@@buyKarma.karma">token</div>
                    <div style="font-size:13px;font-weight:700;color:var(--lav-d);margin-top:6px">{{ pkg.currency }} {{ pkg.price }}</div>
                  </button>
                }
              </div>

              @if (selected()) {
                <!-- Provider tabs — MercadoPago first (default provider); each active state
                     is themed in that provider's own brand color, not the app's --lav token. -->
                <div style="display:flex;gap:8px;margin-bottom:12px">
                  <button
                    class="provider-tab"
                    (click)="selectProvider('mercadopago')"
                    [style]="selectedProvider() === 'mercadopago'
                      ? 'flex:1;border:2px solid #009EE3;background:#E5F6FD;border-radius:10px;padding:8px;font-weight:700;cursor:pointer;color:#00435c'
                      : 'flex:1;border:1.5px solid var(--border);background:#fff;border-radius:10px;padding:8px;font-weight:600;cursor:pointer;color:var(--t3)'">
                    MercadoPago
                  </button>
                  <button
                    class="provider-tab"
                    (click)="selectProvider('paypal')"
                    [style]="selectedProvider() === 'paypal'
                      ? 'flex:1;border:2px solid var(--lav-d);background:var(--lav);border-radius:10px;padding:8px;font-weight:700;cursor:pointer'
                      : 'flex:1;border:1.5px solid var(--border);background:#fff;border-radius:10px;padding:8px;font-weight:600;cursor:pointer;color:var(--t3)'">
                    PayPal
                  </button>
                </div>

                <!-- State B: PayPal SDK loading / button rendering (real mode) -->
                @if (selectedProvider() === 'paypal' && !isMockMode) {
                  @if (paypalLoading()) {
                    <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px 16px;gap:10px">
                      <div style="width:30px;height:30px;border-radius:50%;border:3px solid var(--lav);border-top-color:var(--lav-d);animation:spin .7s linear infinite"></div>
                      <div style="font-size:11px;color:var(--t3)" i18n="@@buyKarma.paypalLoading">Cargando botón de pago…</div>
                    </div>
                  }
                  <!-- Container must always be in the layout (never display:none) so the
                       ResizeObserver can detect when PayPal renders content into it. -->
                  <div id="paypal-btn-container" style="min-height:48px"></div>
                }
                @if (selectedProvider() === 'paypal' && isMockMode) {
                  <button class="btn-pill btn-primary"
                          style="width:100%;justify-content:center"
                          (click)="simulatePurchase()"
                          i18n="@@buyKarma.simulateBtn">
                    🎮 Simular compra (modo demo)
                  </button>
                }

                @if (selectedProvider() === 'mercadopago' && !isMockMode) {
                  <div style="text-align:center;font-size:13px;color:var(--t3);margin-bottom:10px">
                    CLP {{ selected()?.prices?.['CLP'] }}
                  </div>
                  <button class="btn-pill btn-mercadopago" data-testid="karma-buy-mp"
                          style="width:100%;justify-content:center"
                          (click)="payWithMercadoPago()"
                          i18n="@@buyKarma.mpPayBtn">
                    Pagar con MercadoPago
                  </button>
                }
                @if (selectedProvider() === 'mercadopago' && isMockMode) {
                  <button class="btn-pill btn-mercadopago"
                          style="width:100%;justify-content:center"
                          (click)="simulateMpPurchase()"
                          i18n="@@buyKarma.simulateBtn">
                    🎮 Simular compra (modo demo)
                  </button>
                }
              }
            }

            <!-- Success state -->
            @if (step() === 'success') {
              <div style="text-align:center;padding:16px 0">
                <div style="font-size:40px">🎉</div>
                <div style="font-size:16px;font-weight:700;color:var(--t1);margin-top:8px"
                     i18n="@@buyKarma.successTitle">¡Token añadido!</div>
                <div style="font-size:13px;color:var(--t3);margin-top:4px">
                  <ng-container i18n="@@buyKarma.successMsg">Tu cuenta fue acreditada con</ng-container>
                  <strong> +{{ karmaAdded() }} ✨</strong>
                </div>
              </div>
            }

            <!-- Error state -->
            @if (step() === 'error') {
              <div style="text-align:center;padding:16px 0">
                <div style="font-size:13px;color:oklch(50% .18 25)">⚠ {{ errorMsg() }}</div>
                <button class="btn-pill btn-ghost"
                        style="margin-top:12px"
                        (click)="resetToSelect()"
                        i18n="@@buyKarma.retryBtn">Reintentar</button>
              </div>
            }
          }
          }

        </div>

      </div>
    </div>
  `,
})
export class BuyKarmaModalComponent implements OnDestroy {
  private readonly api   = inject(ApiService);
  private readonly karma = inject(KarmaService);

  /** F28: the app sells nothing; this modal is the single entry point, so the notice here covers every buy button. */
  readonly isNative = inject(PlatformService).isNative;
  readonly paymentsNotice = appPaymentsNotice();

  readonly isMockMode = environment.useMocks;

  closed      = output<void>();
  karmaGained = output<number>();

  packages      = signal<KarmaPackage[]>([]);
  selected      = signal<KarmaPackage | null>(null);
  step          = signal<'select' | 'success' | 'error' | 'mp-confirm'>('select');
  loading       = signal(true);
  errorMsg      = signal('');
  karmaAdded    = signal(0);
  paypalLoading = signal(false); // true while PayPal SDK loads / button renders
  paying        = signal(false); // true during createOrder or captureOrder network calls

  selectedProvider = signal<'paypal' | 'mercadopago'>('mercadopago');

  // Set by NavShellComponent when the app boots with ?mp_purchase=... in the URL
  // (see core/karma/mp-return.util.ts + app.config.ts's APP_INITIALIZER).
  confirmingPurchaseRef = input<string | null>(null);
  confirmingStatus      = input<'success' | 'failure' | 'pending' | null>(null);

  private mpPollTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private mpConfirmStarted = false;

  // PayPal-specific: lazily-injected SDK script element
  private paypalScriptEl: HTMLScriptElement | null = null;
  // Watches #paypal-btn-container growth and scrolls it into view once rendered
  private paypalResizeObserver: ResizeObserver | null = null;

  constructor() {
    if (this.isNative) return;

    this.api.getKarmaPackages().subscribe(res => {
      this.packages.set(res.packages);
      this.loading.set(false);
    });

    effect(() => {
      const ref = this.confirmingPurchaseRef();
      if (!ref || this.mpConfirmStarted) return;
      this.mpConfirmStarted = true;

      if (this.confirmingStatus() === 'failure') {
        this.errorMsg.set('El pago con MercadoPago fue rechazado o cancelado.');
        this.step.set('error');
      } else {
        this.step.set('mp-confirm');
        this.pollMpStatus(ref, 0);
      }
    });
  }

  selectPackage(pkg: KarmaPackage): void {
    this.selected.set(pkg);
    if (!this.isMockMode && this.selectedProvider() === 'paypal') {
      this.paypalLoading.set(true); // show spinner while SDK loads / button renders
      setTimeout(() => this.loadPayPalAndRender(pkg), 50);
    }
  }

  selectProvider(provider: 'paypal' | 'mercadopago'): void {
    this.selectedProvider.set(provider);
    const pkg = this.selected();
    if (provider === 'paypal' && pkg && !this.isMockMode) {
      this.paypalLoading.set(true);
      setTimeout(() => this.loadPayPalAndRender(pkg), 50);
    }
  }

  payWithMercadoPago(): void {
    const pkg = this.selected();
    if (!pkg) return;
    this.paying.set(true);
    this.api.createMpPreference(pkg.id).subscribe({
      next: res => { window.location.href = res.initPoint; },
      error: () => {
        this.paying.set(false);
        this.errorMsg.set('No se pudo iniciar el pago con MercadoPago. Intenta de nuevo.');
        this.step.set('error');
      },
    });
  }

  simulateMpPurchase(): void {
    const pkg = this.selected();
    if (!pkg) return;
    this.paying.set(true);
    firstValueFrom(this.api.createMpPreference(pkg.id))
      .then(created => firstValueFrom(this.api.getMpPurchaseStatus(created.preferenceId)))
      .then(res => {
        this.paying.set(false);
        this.karmaAdded.set(res.karmaAdded ?? 0);
        this.karma.purchaseComplete(res.karmaAdded ?? 0);
        this.karmaGained.emit(res.karmaAdded ?? 0);
        this.step.set('success');
      })
      .catch(() => {
        this.paying.set(false);
        this.errorMsg.set('Error en simulación.');
        this.step.set('error');
      });
  }

  private pollMpStatus(purchaseRef: string, attempt: number): void {
    const MAX_ATTEMPTS = 12;
    this.api.getMpPurchaseStatus(purchaseRef).subscribe({
      next: res => {
        if (res.status === 'completed') {
          this.karmaAdded.set(res.karmaAdded ?? 0);
          this.karma.purchaseComplete(res.karmaAdded ?? 0);
          this.karmaGained.emit(res.karmaAdded ?? 0);
          this.step.set('success');
        } else if (res.status === 'failed' || res.status === 'refunded') {
          this.errorMsg.set('El pago con MercadoPago fue rechazado o cancelado.');
          this.step.set('error');
        } else if (attempt + 1 >= MAX_ATTEMPTS) {
          this.errorMsg.set('Tu pago sigue procesándose. Revisa tu saldo de token en unos minutos.');
          this.step.set('error');
        } else {
          this.mpPollTimeoutId = setTimeout(() => this.pollMpStatus(purchaseRef, attempt + 1), 2000);
        }
      },
      error: () => {
        this.errorMsg.set('No pudimos confirmar tu pago. Intenta más tarde.');
        this.step.set('error');
      },
    });
  }

  private loadPayPalAndRender(pkg: KarmaPackage): void {
    const win = window as unknown as Record<string, unknown>;
    if (win['paypal']) {
      this.renderPayPalButton(pkg);
      return;
    }
    if (this.paypalScriptEl) return; // already loading

    const s = document.createElement('script');
    s.src = `https://www.paypal.com/sdk/js?client-id=${environment.paypalClientId}&currency=${pkg.currency}`;
    s.onload  = () => this.renderPayPalButton(pkg);
    s.onerror = () => {
      this.paypalLoading.set(false);
      this.errorMsg.set('No se pudo cargar el SDK de pago. Revisa tu conexión.');
      this.step.set('error');
    };
    document.head.appendChild(s);
    this.paypalScriptEl = s;
  }

  private renderPayPalButton(pkg: KarmaPackage): void {
    const container = document.getElementById('paypal-btn-container');
    if (!container) return;
    container.innerHTML = ''; // clear previous render

    const win = window as unknown as Record<string, unknown>;
    const paypal = win['paypal'] as {
      Buttons: (opts: {
        createOrder: () => Promise<string>;
        onApprove: (data: { orderID: string }) => Promise<void>;
        onError: () => void;
      }) => { render: (selector: string) => void };
    };

    paypal.Buttons({
      // During createOrder, PayPal is showing its own payment popup — we must
      // NOT set paying=true here because that collapses @if(!paying()), removes
      // #paypal-btn-container from the DOM, and breaks the PayPal SDK flow.
      createOrder: () =>
        firstValueFrom(this.api.createKarmaOrder(pkg.id).pipe(map(r => r.orderID))),

      // onApprove fires after PayPal closes its UI and the user has approved.
      // Only NOW is it safe to show our spinner (container no longer needed).
      onApprove: (data: { orderID: string }) => {
        this.paying.set(true);
        return firstValueFrom(this.api.captureKarmaOrder(data.orderID)).then(res => {
          this.paying.set(false);
          this.karmaAdded.set(res.karmaAdded);
          this.karma.purchaseComplete(res.karmaAdded);
          this.karmaGained.emit(res.karmaAdded);
          this.step.set('success');
        });
      },

      onError: () => {
        this.paying.set(false);
        this.errorMsg.set('El pago falló. Por favor intenta de nuevo.');
        this.step.set('error');
      },
    }).render('#paypal-btn-container');

    // Auto-scroll the modal body to reveal PayPal's UI as it renders.
    // PayPal injects buttons and optional Pay Later / credit messaging
    // asynchronously, so we watch the container's height with a ResizeObserver
    // and scroll it into view the moment it gains content.
    this.paypalResizeObserver?.disconnect();
    this.paypalResizeObserver = new ResizeObserver(entries => {
      if ((entries[0]?.contentRect.height ?? 0) > 0) {
        this.paypalLoading.set(false); // hide spinner, reveal rendered PayPal button
        container.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        this.paypalResizeObserver?.disconnect();
        this.paypalResizeObserver = null;
      }
    });
    this.paypalResizeObserver.observe(container);
  }

  simulatePurchase(): void {
    const pkg = this.selected();
    if (!pkg) return;
    this.paying.set(true);
    firstValueFrom(
      this.api.createKarmaOrder(pkg.id).pipe(map(r => r.orderID)),
    ).then(orderID =>
      firstValueFrom(this.api.captureKarmaOrder(orderID))
    ).then(res => {
      this.paying.set(false);
      this.karmaAdded.set(res.karmaAdded);
      this.karma.purchaseComplete(res.karmaAdded);
      this.karmaGained.emit(res.karmaAdded);
      this.step.set('success');
    }).catch(() => {
      this.paying.set(false);
      this.errorMsg.set('Error en simulación.');
      this.step.set('error');
    });
  }

  resetToSelect(): void {
    this.step.set('select');
    this.errorMsg.set('');
  }

  ngOnDestroy(): void {
    this.paypalResizeObserver?.disconnect();
    this.paypalResizeObserver = null;
    if (this.mpPollTimeoutId) clearTimeout(this.mpPollTimeoutId);
    // Clean up dynamically injected PayPal script only if SDK hasn't loaded yet
    const win = window as unknown as Record<string, unknown>;
    if (this.paypalScriptEl && !win['paypal']) {
      this.paypalScriptEl.remove();
      this.paypalScriptEl = null;
    }
  }
}
