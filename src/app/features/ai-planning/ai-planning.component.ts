import { StayLengthComponent } from '../../shared/stay-length/stay-length.component';
import { AttractionNamePipe } from '../../shared/pipes/attraction-name.pipe';
import { GameAssetsService } from '../../core/game/game-assets.service';
import { Component, inject, signal, computed, input, effect, output, linkedSignal, ChangeDetectionStrategy, OnDestroy, OnInit, ElementRef, Injector, afterNextRender, untracked } from '@angular/core';
import { ToastService } from '../../core/ui/toast.service';
import { KarmaService } from '../../core/karma/karma.service';
import { Subscription } from 'rxjs';
import { AttractionCategory, getCategoryMeta, getAllCategories } from '../../core/models/attraction-category';
import { ApiService } from '../../core/api/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { TripService } from '../trip/trip.service';
import { SavedPlansService } from '../../core/saved-plans/saved-plans.service';
import { KarmaModalService } from '../../core/karma/karma-modal.service';
import { TripSuggestion, SuggestTripsResponse, PlanChangeInfo, PlanSessionOptions, AiPlanViewPayload, PlanTripRequest } from '../../core/models/ai.model';
import { citiesPlanOption } from '../../core/ai/cities-plan-option.util';
import { readAiLastInputs, writeAiLastInputs } from '../../core/ai/ai-last-inputs';
import { Trip, TripStop, TransitLeg, TransitSegment, TransitMode, PlannedAttraction, CostSettings, DEFAULT_COST_SETTINGS } from '../../core/models/trip.model';
import { CostSettingsComponent } from '../../shared/cost-settings/cost-settings.component';
import { plannedDurationMinutes } from '../../core/utils/planned-duration.util';
import { isMinorChange, toSessionOptions, planChangeRatio, CHANGE_THRESHOLD, FREE_CHANGE_LIMIT } from '../../core/ai/plan-change-detector.util';
import { formatDMY } from '../../core/utils/event-datetime.util';
import { Attraction } from '../../core/models/comment.model';
import { WORLD_CITIES } from '../../data/cities.data';
import { getAttractions, findCuratedAttraction } from '../../data/attractions.data';
import { DurationPipe } from '../../shared/pipes/duration.pipe';
import { NavShellComponent } from '../nav/nav-shell.component';
import { DatePickerComponent } from '../../shared/date-picker/date-picker.component';
import { FlagIconComponent } from '../../shared/flag-icon/flag-icon.component';
import { PlanSlideshowComponent } from '../../shared/plan-slideshow/plan-slideshow.component';
import { PlanPresentationPillComponent } from '../../shared/plan-presentation-pill/plan-presentation-pill.component';
import { MielRunnerComponent } from '../../shared/miel-runner/miel-runner.component';
import { backdropImages } from '../../core/game/runner-backdrop.util';
import { buildPlanSlideshowItems } from '../../shared/plan-slideshow/plan-slideshow.util';
import { SlideshowItem } from '../../core/models/plan-slideshow.model';
import { LocaleService } from '../../core/i18n/locale.service';
import { CityMultiPickerComponent } from '../../shared/city-multi-picker/city-multi-picker.component';
import { sortPlannedByDate } from '../../core/utils/planned-order.util';
import { AttractionPreviewPopoverComponent } from '../shared-trip/attraction-preview-popover.component';
import { previewCardPosition, previewCardTapPosition } from '../shared-trip/attraction-preview-position.util';

type Step = 'preferences' | 'options' | 'result';
type AiMode = 'cities' | 'text';
type AiFlow = 'simple' | 'advanced';

const AI_PLAN_CELEBRATE_MS = 2600;

/**
 * Most highlight pills a suggestion card shows. Mirrors the backend's prompt
 * target/cap agreed on `fix/ai-prompt-audit` (3 asked, ≤4 kept, each ≤40 chars).
 */
export const MAX_VISIBLE_HIGHLIGHTS = 4;

/** Backend zod cap on `preferences` for POST /ai/suggest and /ai/plan (ai.schemas.ts). Over it → 400. */
export const MAX_PREFERENCES_CHARS = 2000;
/** Counter switches to its warning style at this share of `MAX_PREFERENCES_CHARS`. */
const PREFERENCES_WARN_RATIO = 0.9;
/** Backend keeps a user-renamed selectedOption title but truncates it to this length. */
export const MAX_PLAN_TITLE_CHARS = 60;

/** Trims, drops blank/duplicate entries, and caps the list to `MAX_VISIBLE_HIGHLIGHTS`. */
export function visibleHighlights(highlights: readonly string[] | null | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of highlights ?? []) {
    const h = (raw ?? '').trim();
    if (!h || seen.has(h)) continue;
    seen.add(h);
    out.push(h);
    if (out.length === MAX_VISIBLE_HIGHLIGHTS) break;
  }
  return out;
}

@Component({
    selector: 'app-ai-planning',
    imports: [StayLengthComponent, AttractionNamePipe, DurationPipe, NavShellComponent, DatePickerComponent, FlagIconComponent, PlanSlideshowComponent, PlanPresentationPillComponent, MielRunnerComponent, CostSettingsComponent, CityMultiPickerComponent, AttractionPreviewPopoverComponent],
    changeDetection: ChangeDetectionStrategy.Eager,
    template: `
    <div class="ai-plan-page">

      <div class="shared-bg"></div>
      <div class="shared-bg-frost"></div>

      <app-nav (logoClick)="close.emit()" />

      <div class="shared-body">

        @if (!auth.isLoggedIn() && auth.sessionMayExist()) {
          <!-- Refresh / deep link: the access token is still being restored from the refresh cookie (Feature 68). -->
          <div class="ai-plan-gate ai-plan-restoring" i18n="@@aiplan.restoringSession">Cargando…</div>
        } @else if (!auth.isLoggedIn()) {
          <!-- Auth gate -->
          <div class="ai-plan-gate">
            <div style="font-size:48px;margin-bottom:12px">🔒</div>
            <div style="font-size:18px;font-weight:600;color:var(--t1);margin-bottom:6px"
                 i18n="@@aiplan.authTitle">Inicia sesión para continuar</div>
            <div style="font-size:13px;color:var(--t3)"
                 i18n="@@aiplan.authDesc">Debes iniciar sesión para usar el planificador IA.</div>
          </div>

        } @else {

          <div style="width:100%;max-width:640px;margin:0 auto;display:flex;flex-direction:column">

          <!-- Header -->
          <div class="ai-plan-header-row">
            <div class="ai-plan-header-dog-wrap">
              <img class="csc-dog ai-plan-header-dog" src="/small-black-dog.png" alt="Asistente Miel" draggable="false" />
            </div>
            <div class="shared-header">
              <div class="shared-header-name" i18n="@@aiplan.title">Tu próximo viaje, diseñado por IA</div>
              @if (simpleView()) {
                <div class="shared-header-owner" i18n="@@aiplan.subtitleSimple">Elige tus ciudades y te armamos el plan completo</div>
              } @else {
                <div class="shared-header-owner" i18n="@@aiplan.subtitle">Cuéntanos qué buscas y generamos opciones personalizadas para ti</div>
              }
              @if (!firstRunView()) {
                <div class="ai-plan-karma-note" i18n="@@aiplan.karmaCost">Esta acción cuesta 10 tokens ⭐ en total</div>
              }
            </div>
          </div>

          <!-- Step indicator (the free first run has no options step) -->
          @if (!firstRunView()) {
          <div class="ai-plan-steps">
            <div class="ai-plan-step" [class.active]="step() === 'preferences'" [class.done]="step() !== 'preferences'">
              <span class="ai-plan-step-n">1</span>
              <span i18n="@@aiplan.step1">Preferencias</span>
            </div>
            <div class="ai-plan-step-line"></div>
            @if (simpleView()) {
              <div class="ai-plan-step disabled" aria-disabled="true">
                <span class="ai-plan-step-n">2</span>
                <span i18n="@@aiplan.step2">Elige opción</span>
                <span class="ai-plan-step-hint" i18n="@@aiplan.step2AdvancedOnly">Solo en modo avanzado</span>
              </div>
            } @else {
              <div class="ai-plan-step" [class.active]="step() === 'options'" [class.done]="step() === 'result'">
                <span class="ai-plan-step-n">2</span>
                <span i18n="@@aiplan.step2">Elige opción</span>
              </div>
            }
            <div class="ai-plan-step-line"></div>
            <div class="ai-plan-step" [class.active]="step() === 'result'">
              <span class="ai-plan-step-n">3</span>
              <span i18n="@@aiplan.step3">Tu plan</span>
            </div>
          </div>
          }

          @if (error()) {
            <div class="ai-plan-error">⚠️ {{ error() }}</div>
          }

          <!-- ── Change info banners ── -->
          @if (changeWarning()) {
            <div class="ai-change-warn-card">
              <div class="ai-change-warn-icon">🔄</div>
              <div class="ai-change-warn-title" i18n="@@aiplan.minorChangeTitle">Cambio menor detectado</div>
              <div class="ai-change-warn-body">
                <span i18n="@@aiplan.minorChangeBody">Esta modificación es ≤20% del plan original.</span>
                <strong> {{ changeWarning()!.freeChangesRemaining }} </strong>
                <span i18n="@@aiplan.minorChangeFreeLeft">cambios gratuitos restantes.</span>
              </div>
              <button class="btn-pill btn-outline" style="margin-top:8px"
                      (click)="changeWarning.set(null)" type="button"
                      i18n="@@aiplan.changeWarnDismiss">Entendido</button>
            </div>
          }

          @if (changeCharged()) {
            <div class="ai-change-charged-card">
              <div class="ai-change-charged-icon">⭐</div>
              <div class="ai-change-charged-title">
                @if (changeCharged()!.reason === 'major_change') {
                  <span i18n="@@aiplan.majorChangeTitle">Cambio significativo (>20%)</span>
                } @else {
                  <span i18n="@@aiplan.limitReachedTitle">Límite de cambios gratuitos alcanzado</span>
                }
              </div>
              @if (simpleView()) {
                <div class="ai-change-charged-body" i18n="@@aiplan.changeChargedBodySimple">Se descontaron 9 Tokens ⭐ por este cambio.</div>
              } @else {
                <div class="ai-change-charged-body" i18n="@@aiplan.changeChargedBody">Se descontó 1 token ⭐ por este cambio.</div>
              }
              <button class="btn-pill btn-outline" style="margin-top:8px"
                      (click)="changeCharged.set(null)" type="button"
                      i18n="@@aiplan.changeChargedDismiss">Entendido</button>
            </div>
          }

          <!-- ── Pre-call change confirmation (plan) ── -->
          @if (planConfirmPending()) {
            <div class="ai-confirm-charge-card" role="alertdialog" tabindex="-1" aria-labelledby="aiPlanConfirmTitle">
              <div class="ai-confirm-charge-icon">💸</div>
              <div class="ai-confirm-charge-title" id="aiPlanConfirmTitle">
                @if (planConfirmPending()!.reason === 'major_change') {
                  <span i18n="@@aiplan.confirmMajorTitle">Cambio mayor al 20% detectado</span>
                } @else {
                  <span i18n="@@aiplan.confirmLimitTitle">Has usado tus 3 cambios gratuitos</span>
                }
              </div>
              @if (simpleView()) {
                <div class="ai-confirm-charge-body" i18n="@@aiplan.confirmChargeSimple">
                  Esta acción costará 9 Tokens ⭐. ¿Deseas continuar?
                </div>
              } @else {
                <div class="ai-confirm-charge-body" i18n="@@aiplan.confirmChargeBody">
                  Esta acción costará 1 token ⭐. ¿Deseas continuar?
                </div>
              }
              <div class="ai-plan-actions">
                <button class="btn-pill btn-outline"
                        (click)="planConfirmPending.set(null)" type="button"
                        i18n="@@aiplan.confirmCancel">Cancelar</button>
                @if (simpleView()) {
                  <button class="btn-pill btn-primary"
                          (click)="executePlan()" type="button"
                          i18n="@@aiplan.confirmProceedSimple">Sí, continuar (−9 Tokens)</button>
                } @else {
                  <button class="btn-pill btn-primary"
                          (click)="executePlan()" type="button"
                          i18n="@@aiplan.confirmProceed">Sí, continuar (−1 token)</button>
                }
              </div>
            </div>
          }

          <!-- ── Pre-suggest change confirmation ── -->
          @if (suggestConfirmPending()) {
            <div class="ai-confirm-charge-card" role="alertdialog" tabindex="-1" aria-labelledby="aiSuggestConfirmTitle">
              <div class="ai-confirm-charge-icon">💸</div>
              <div class="ai-confirm-charge-title" id="aiSuggestConfirmTitle">
                @if (suggestConfirmPending()!.reason === 'major_change') {
                  <span i18n="@@aiplan.confirmMajorTitle">Cambio mayor al 20% detectado</span>
                } @else if (suggestConfirmPending()!.reason === 'limit_reached') {
                  <span i18n="@@aiplan.confirmLimitTitle">Has usado tus 3 cambios gratuitos</span>
                } @else {
                  <span i18n="@@aiplan.confirmNewBatchTitle">Cambiaste tus datos</span>
                }
              </div>
              @if (suggestCharged()) {
                <div class="ai-confirm-charge-body" i18n="@@aiplan.suggestNewBatchBody">
                  Con estos datos la IA crea opciones nuevas: generarlas cuesta 8 Tokens ⭐.
                </div>
              }
              @if (suggestConfirmPending()!.reason !== 'new_batch') {
                <div class="ai-confirm-charge-body" i18n="@@aiplan.suggestConfirmBody">
                  Si regeneras las opciones con este ajuste, el plan resultante costará 1 token ⭐. ¿Quieres continuar?
                </div>
              }
              <div class="ai-plan-actions">
                <button class="btn-pill btn-outline"
                        (click)="suggestConfirmPending.set(null)" type="button"
                        i18n="@@aiplan.confirmCancel">Cancelar</button>
                <button class="btn-pill btn-primary"
                        (click)="confirmSuggest()" type="button"
                        i18n="@@aiplan.suggestConfirmProceed">Sí, regenerar opciones</button>
              </div>
            </div>
          }

          <!-- ── F79 first run: one step, free, saved by the server ── -->
          @if (step() === 'preferences' && firstRun()) {
            <div class="ai-plan-card ai-first-card">
              <p class="ai-first-banner" i18n="@@firstplan.banner">Tu primer plan es un regalo 🎁 No gasta Tokens: tus 10 Tokens siguen intactos.</p>

              <div class="ai-plan-field">
                <span class="ai-plan-label" i18n="@@aiplan.citiesLabel">¿A qué ciudades quieres ir?</span>
                <app-city-multi-picker [max]="MAX_CITIES_FIRST_RUN" [(selected)]="cities" [limitNote]="firstRunLimitNote" />
              </div>

              <div class="ai-plan-field">
                <label class="ai-plan-label" for="aiFirstDays" i18n="@@firstplan.daysTotal">Días en total (todas las ciudades)</label>
                <input id="aiFirstDays" class="form-input" type="number" min="1" max="60"
                       [value]="duration() ?? ''" (input)="setDuration($any($event.target).value)"
                       i18n-placeholder="@@aiplan.durationPlaceholder" placeholder="Ej: 14" />
                @if (citiesDaysNote(); as note) {
                  <p class="ai-plan-days-note" role="status">{{ note }}</p>
                }
              </div>

              <div class="ai-plan-field">
                <label class="ai-plan-label" i18n="@@aiplan.startDateLabel">Fecha de inicio</label>
                <app-date-picker [initialDate]="startDate()" (dateChange)="startDate.set($event)" />
              </div>

              <div class="ai-plan-field">
                <label class="ai-plan-label" i18n="@@aiplan.categoriesLabel">Tipos de experiencia (opcional)</label>
                <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:4px">
                  @for (cat of allCategoryMeta; track cat.code) {
                    <button type="button" class="att-filter-chip"
                            [class.active]="selectedCategories().includes(cat.code)"
                            [style.--chip-bg]="cat.bg" (click)="toggleCategory(cat.code)">
                      {{ cat.icon }} {{ cat.label }}
                    </button>
                  }
                </div>
              </div>

              <button class="btn-pill btn-primary ai-plan-submit ai-first-submit" type="button"
                      [disabled]="firstPlanLoading() || !canSuggest()" (click)="startFirstPlan()">
                @if (firstPlanLoading()) { ⏳ } @else { 🎁 }
                <span i18n="@@firstplan.cta">Crear mi plan gratis</span>
              </button>
              <button type="button" class="ai-first-link" (click)="viewFeaturedTrips.emit()"
                      i18n="@@firstplan.seeReady">⭐ Ver planes listos para copiar</button>
            </div>
          }

          <!-- ── Step 1: Preferences form ── -->
          @if (step() === 'preferences' && !firstRun()) {
            <div class="ai-plan-card">
              <div class="ai-card-head">
                @if (aiFlow() === 'simple') {
                  <div class="ai-plan-card-title" i18n="@@aiplan.simpleTitle">¿A dónde quieres ir?</div>
                } @else {
                  <div class="ai-plan-card-title" i18n="@@aiplan.prefTitle">¿Qué tipo de viaje buscas?</div>
                }
                <button type="button" role="switch" class="ai-flow-switch"
                        [attr.aria-checked]="aiFlow() === 'advanced'"
                        [attr.aria-disabled]="flowLocked() ? 'true' : null"
                        [attr.aria-describedby]="flowLocked() ? 'aiFlowLocked' : null"
                        (click)="toggleFlow()">
                  <span class="ai-flow-switch-label ai-flow-switch-label--long" i18n="@@aiplan.flowSwitch">Modo avanzado</span>
                  <span class="ai-flow-switch-label ai-flow-switch-label--short" i18n="@@aiplan.flowSwitchShort">Avanzado</span>
                  <span class="ai-flow-switch-track" aria-hidden="true"><span class="ai-flow-switch-knob"></span></span>
                </button>
              </div>
              @if (flowLocked()) {
                <p class="ai-flow-locked" id="aiFlowLocked" i18n="@@aiplan.flowLocked">Para cambiar de modo, empieza de nuevo.</p>
              }

              @if (aiFlow() === 'simple') {
              <div class="ai-plan-field">
                <span class="ai-plan-label" i18n="@@aiplan.citiesLabel">¿A qué ciudades quieres ir?</span>
                <app-city-multi-picker [max]="MAX_CITIES_REGULAR" [(selected)]="cities" [limitNote]="citiesLimitNote" />
              </div>

              <div class="ai-plan-row">
                <div class="ai-plan-field">
                  <label class="ai-plan-label" for="aiSimpleDays" i18n="@@firstplan.daysTotal">Días en total (todas las ciudades)</label>
                  <input id="aiSimpleDays" class="form-input" type="number" min="1" max="60"
                         [value]="duration() ?? ''" (input)="setDuration($any($event.target).value)"
                         i18n-placeholder="@@aiplan.durationPlaceholder" placeholder="Ej: 14" />
                  @if (citiesDaysNote(); as note) {
                    <p class="ai-plan-days-note" role="status">{{ note }}</p>
                  }
                </div>
                <div class="ai-plan-field">
                  <label class="ai-plan-label" i18n="@@aiplan.startDateLabel">Fecha de inicio</label>
                  <app-date-picker [initialDate]="startDate()" (dateChange)="startDate.set($event)" />
                </div>
              </div>

              @let simpleAnalysis = planChangeAnalysis();
              @if (simpleRerun() && simpleAnalysis.preview === 'free') {
                <p class="ai-simple-free-note" role="status" i18n="@@aiplan.simpleFreeNote">Cambio pequeño: <strong>gratis</strong> · Cambios gratis {{ simpleAnalysis.freeRemaining }}/{{ FREE_CHANGE_LIMIT }}</p>
              }
              <button class="btn-pill btn-primary ai-plan-submit ai-simple-submit"
                      [disabled]="loading() || !canSuggest()"
                      (click)="planSimple()"
                      type="button">
                @if (loading()) { ⏳ } @else { ✨ }
                @if (!simpleRerun()) {
                  <span i18n="@@aiplan.simpleCta">Crear mi plan · 9 Tokens</span>
                } @else if (simpleAnalysis.preview === 'free') {
                  <span i18n="@@aiplan.simpleRerunFree">Volver a crear mi plan · gratis</span>
                } @else {
                  <span i18n="@@aiplan.simpleRerunPaid">Volver a crear mi plan · 9 Tokens</span>
                }
              </button>
              } @else {

              <div class="ai-mode-switch" role="tablist" i18n-aria-label="@@aiplan.modeLabel" aria-label="Cómo quieres planificar">
                <button type="button" role="tab" class="btn-pill"
                        [class.btn-primary]="aiMode() === 'cities'" [class.btn-ghost]="aiMode() !== 'cities'"
                        [attr.aria-selected]="aiMode() === 'cities'" (click)="setMode('cities')"
                        i18n="@@aiplan.modeCities">Ciudades</button>
                <button type="button" role="tab" class="btn-pill"
                        [class.btn-primary]="aiMode() === 'text'" [class.btn-ghost]="aiMode() !== 'text'"
                        [attr.aria-selected]="aiMode() === 'text'" (click)="setMode('text')"
                        i18n="@@aiplan.modeText">Texto libre</button>
              </div>

              @if (aiMode() === 'cities') {
              <div class="ai-plan-field">
                <span class="ai-plan-label" i18n="@@aiplan.citiesLabel">¿A qué ciudades quieres ir?</span>
                <app-city-multi-picker [max]="MAX_CITIES_REGULAR" [(selected)]="cities" [limitNote]="citiesLimitNote" />
              </div>
              } @else {
              <div class="ai-plan-field">
                <label class="ai-plan-label" for="aiPlanPrefs" i18n="@@aiplan.prefLabel">Describe tu viaje ideal</label>
                <textarea id="aiPlanPrefs" class="ai-plan-textarea"
                          [value]="preferences()"
                          (input)="preferences.set($any($event.target).value)"
                          rows="4"
                          [attr.maxlength]="maxPreferencesChars"
                          aria-describedby="aiPlanPrefsCount"
                          i18n-placeholder="@@aiplan.prefPlaceholder"
                          placeholder="Ej: quiero un viaje romántico con mi pareja, priorizando gastronomía y museos, sin demasiado transporte…"
                          ></textarea>
                <div id="aiPlanPrefsCount" class="ai-plan-count"
                     [class.ai-plan-count-warn]="preferencesNearLimit()"
                     i18n="@@aiplan.prefCount">{{ preferences().length }} / {{ maxPreferencesChars }}</div>
              </div>
              }

              <div class="ai-plan-row">
                <div class="ai-plan-field">
                  <label class="ai-plan-label" i18n="@@aiplan.durationLabel">Duración (días)</label>
                  <input class="form-input"
                         type="number" min="1" max="60"
                         [value]="duration() ?? ''"
                         (input)="setDuration($any($event.target).value)"
                         i18n-placeholder="@@aiplan.durationPlaceholder"
                         placeholder="Ej: 14" />
                  @if (citiesDaysNote(); as note) {
                    <p class="ai-plan-days-note" role="status">{{ note }}</p>
                  }
                </div>
                <div class="ai-plan-field">
                  <label class="ai-plan-label" i18n="@@aiplan.budgetLabel">Presupuesto estimado para todo el viaje</label>
                  <input class="form-input"
                         type="text"
                         [value]="budget()"
                         (input)="budget.set($any($event.target).value)"
                         i18n-placeholder="@@aiplan.budgetPlaceholder"
                         placeholder="Ej: 500-1000 USD" />
                </div>
              </div>

              <div class="ai-plan-field">
                <label class="ai-plan-label" i18n="@@aiplan.startDateLabel">Fecha de inicio</label>
                <app-date-picker [initialDate]="startDate()"
                                 (dateChange)="startDate.set($event)" />
              </div>

              <div class="ai-plan-field">
                <label class="ai-plan-label" i18n="@@aiplan.categoriesLabel">Tipos de experiencia (opcional)</label>
                <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:4px">
                  @for (cat of allCategoryMeta; track cat.code) {
                    <button type="button"
                            class="att-filter-chip"
                            [class.active]="selectedCategories().includes(cat.code)"
                            [style.--chip-bg]="cat.bg"
                            (click)="toggleCategory(cat.code)">
                      {{ cat.icon }} {{ cat.label }}
                    </button>
                  }
                </div>
              </div>

              <!-- ── Live change analysis (always visible on Step 1) ── -->
              @let analysis = planChangeAnalysis();
              <!-- Stats row -->
              <div class="ai-change-stats">
                <span>
                  <span i18n="@@aiplan.statsFreeLabel">Cambios gratuitos:</span>
                  <strong [style.color]="analysis.freeRemaining === 0 ? '#e53e3e' : '#38a169'">
                    {{ analysis.freeRemaining }} / {{ FREE_CHANGE_LIMIT }}
                  </strong>
                </span>
                <span>
                  <span i18n="@@aiplan.statsChangeLabel">Cambio actual:</span>
                  <strong [style.color]="analysis.ratio > CHANGE_THRESHOLD_PCT ? '#e53e3e' : '#38a169'">
                    {{ analysis.ratio }}%
                  </strong>
                  <span i18n="@@aiplan.statsThreshold"> / {{ CHANGE_THRESHOLD_PCT }}% libre</span>
                </span>
              </div>
              <!-- Progress bar -->
              <div class="ai-change-bar-track">
                <div class="ai-change-bar-fill"
                     [style.transform]="'scaleX(' + (planChangeBarWidth() / 100) + ')'"
                     [style.background]="analysis.ratio > CHANGE_THRESHOLD_PCT ? '#e53e3e' : '#48bb78'">
                </div>
                <!-- 20% threshold marker -->
                <div class="ai-change-bar-marker" [style.left]="CHANGE_THRESHOLD_PCT + '%'"></div>
              </div>
              <!-- Charged card (only shown when will cost karma) -->
              @if (analysis.preview === 'major_change' || analysis.preview === 'limit_reached') {
                <div class="ai-change-charged-card" style="margin-bottom:4px">
                  <div class="ai-change-charged-icon">💸</div>
                  <div class="ai-change-charged-title">
                    @if (analysis.preview === 'major_change') {
                      <span i18n="@@aiplan.majorChangeTitle">Cambio significativo (>20%)</span>
                    } @else {
                      <span i18n="@@aiplan.limitReachedTitle">Límite de cambios gratuitos alcanzado</span>
                    }
                  </div>
                  <div class="ai-change-charged-body" i18n="@@aiplan.previewChargedBody">
                    El plan se generará como nueva sesión y costará 1 token ⭐.
                  </div>
                </div>
              }
              @if (suggestCharged()) {
                <div class="ai-change-charged-card ai-suggest-cost-note" role="status" style="margin-bottom:4px">
                  <div class="ai-change-charged-icon">✨</div>
                  <div class="ai-change-charged-body" i18n="@@aiplan.previewNewBatchBody">
                    Cambiaste tus datos: "Generar opciones" crea opciones nuevas y cuesta 8 Tokens ⭐. Los cambios gratuitos de arriba son para regenerar el plan.
                  </div>
                </div>
              }

              <button class="btn-pill btn-primary ai-plan-submit"
                      [disabled]="loading() || !canSuggest()"
                      (click)="suggest()"
                      type="button">
                @if (loading()) { ⏳ } @else { ✨ }
                <span i18n="@@aiplan.suggestBtn">Generar opciones</span>
              </button>
              }
            </div>
          }

          <!-- ── Step 2: Pick a suggestion ── -->
          @if (step() === 'options') {
            <div class="ai-plan-card">
              <div class="ai-plan-card-title" i18n="@@aiplan.optTitle">Elige una opción</div>
              <div class="ai-options">
                @for (opt of suggestions()!.options; track opt.id) {
                  <div class="ai-option-card"
                       [class.ai-option-selected]="selectedOption()?.id === opt.id"
                       (click)="selectedOption.set(opt)">
                    <div class="ai-option-title">{{ opt.title }}</div>
                    <div class="ai-option-summary">{{ opt.summary }}</div>
                    <div class="ai-option-highlights">
                      @for (h of visibleHighlights(opt.highlights); track h) {
                        <span class="ai-option-hl">{{ h }}</span>
                      }
                    </div>
                  </div>
                }
              </div>

              @if (selectedOption(); as opt) {
                <div class="ai-plan-name-edit">
                  <label class="ai-plan-name-label" for="aiPlanNameInput" i18n="@@aiplan.planNameLabel">Nombre del plan</label>
                  <input id="aiPlanNameInput" class="form-input" type="text"
                         [attr.maxlength]="maxPlanTitleChars"
                         [value]="opt.title"
                         (input)="updateSelectedOptionTitle($any($event.target).value)" />
                </div>
              }

              <div class="ai-plan-actions ai-plan-actions--split">
                <div class="ai-actions-group">
                  <button class="btn-pill btn-outline"
                          (click)="adjustOptions()"
                          type="button"
                          i18n="@@aiplan.adjustBtn">✏️ Ajustar opciones</button>
                  <button class="btn-pill btn-outline"
                          (click)="step.set('preferences')"
                          type="button"
                          i18n="@@aiplan.backBtn">← Volver</button>
                </div>
                <div class="ai-actions-group">
                  <button class="btn-pill btn-outline"
                          [disabled]="loading()"
                          (click)="suggest()"
                          type="button">
                    @if (loading()) { ⏳ } @else { 🔄 }
                    <span i18n="@@aiplan.regenerateBtn">Generar nuevas opciones</span>
                    @if (auth.isLoggedIn()) {
                      @if (planChangeAnalysis().freeRemaining > 0) {
                        <span class="ai-regen-badge">{{ planChangeAnalysis().freeRemaining }}/{{ FREE_CHANGE_LIMIT }}*</span>
                      } @else {
                        <span class="ai-regen-badge ai-regen-badge--cost" i18n="@@aiplan.regenCostBadge">-1 token</span>
                      }
                    }
                  </button>
                  @if (auth.isLoggedIn() && planChangeAnalysis().freeRemaining > 0) {
                    <p class="ai-regen-note" role="status" i18n="@@aiplan.regenFreeNote">* Cambios gratis restantes</p>
                  }
                  <button class="btn-pill btn-primary"
                          [disabled]="loading() || !selectedOption()"
                          (click)="plan()"
                          type="button">
                    @if (loading()) { ⏳ } @else { 🗺️ }
                    <span i18n="@@aiplan.planBtn">Generar plan completo</span>
                  </button>
                </div>
              </div>
            </div>
          }

          <!-- ── Step 3: View & save result ── -->
          @if (step() === 'result' && generatedTrip()) {
            @if (firstPlanTripId()) {
              <div class="ai-first-saved" role="status">
                <span class="ai-first-saved-check" i18n="@@firstplan.saved">Guardado en tu cuenta ✓</span>
                <span class="ai-first-balance" i18n="@@firstplan.balance">Tus Tokens: {{ karma.karma() }} ⭐</span>
              </div>
            }
            @if (planSlideItems().length > 0) {
              <tb-plan-presentation-pill class="pp-banner" [stops]="generatedTrip()!.stops" [attention]="presentationAttention()" (open)="openPresentation()" />
            }

            <div class="ai-plan-result-header">
              <div class="ai-plan-result-title">{{ generatedTrip()!.title }} <tb-stay-length [stops]="generatedTrip()!.stops" /></div>
              <div class="ai-plan-result-stops">
                @for (stop of generatedTrip()!.stops; track stop.cityId) {
                  @let city = cityFor(stop.cityId);
                  @if (city) {
                    <span class="shared-header-flag" [title]="city.name"><app-flag-icon [flag]="city.flag" [alt]="city.name" [size]="22" /></span>
                  }
                }
              </div>
            </div>

            <div class="itin">

              <!-- Departure -->
              @let dep = legFor('__start__', '__start__');
              @if (dep) {
                <div class="itin-transit itin-edge-transit">
                  <span class="itin-transit-tag" i18n="@@aiplan.departure">Salida 🏠</span>
                  @for (seg of dep.segments; track $index; let sl = $last) {
                    <span class="itin-seg">{{ fmtSeg(seg) }}</span>
                    @if (!sl) { <span class="itin-chain">↓</span> }
                  }
                  @if (dep.segments.length > 1) {
                    <span class="itin-transit-total">Total: {{ fmtDur(totalMins(dep)) }}</span>
                  }
                </div>
                <div class="itin-line"></div>
              }

              @for (stop of generatedTrip()!.stops; track stop.stopId; let i = $index; let last = $last) {
                @let city = cityFor(stop.cityId);
                @if (city) {
                  <div class="itin-city">
                    <div class="itin-city-head">
                      <span class="itin-city-flag"><app-flag-icon [flag]="city.flag" [alt]="city.name" [size]="24" /></span>
                      <div>
                        <div class="itin-city-name">{{ city.name }}</div>
                        <div class="itin-city-country">{{ city.country }}</div>
                        @if (stop.checkIn) {
                          <div class="itin-city-dates">{{ stop.checkIn }} → {{ stop.checkOut }}</div>
                        }
                      </div>
                    </div>

                    @if (stop.lodging || stop.selectedAttractions.length > 0) {
                      <div class="itin-items">
                        @if (stop.lodging) {
                          <div class="itin-item itin-item-lodging">
                            <span class="itin-item-icon">🏨</span>
                            <span class="itin-item-label">{{ stop.lodging.name }}</span>
                            @if (stop.lodging.url) {
                              <a class="itin-link" [href]="stop.lodging.url"
                                 target="_blank" rel="noopener noreferrer"
                                 (click)="$event.stopPropagation()">🔗</a>
                            }
                          </div>
                        }
                        @let sortedAtts = sortPlannedByDate(stop);
                        @for (planned of sortedAtts; track $index; let attIdx = $index) {
                          @let att = attFor(stop.cityId, planned.attractionId!); <!-- AI plans never contain personal entries -->
                          @if (att) {
                            @let attDate = planned.date || stop.checkIn;
                            @if (attIdx > 0 && attDate !== (sortedAtts[attIdx - 1].date || stop.checkIn)) {
                              <div class="itin-day-divider"></div>
                            }
                            <div class="itin-item"
                                 (mouseenter)="onAttHover($event, att)"
                                 (mouseleave)="onAttHoverLeave()">
                              <span class="itin-item-icon">{{ att.icon }}</span>
                              <span class="itin-item-label"
                                    tabindex="0"
                                    (focus)="onAttHover($event, att)"
                                    (blur)="onAttHoverLeave()"
                                    (click)="onAttClick($event, att)">{{ att | attName }}</span>
                              <span class="itin-item-meta">
                                @if (attDate) { {{ shortDate(attDate) }} · }{{ planned.startTime }} · {{ plannedMinutes(planned, att) | duration }}
                              </span>
                            </div>
                          }
                        }
                      </div>
                    }
                  </div>

                  @if (!last) {
                    @let nextStop = generatedTrip()!.stops[i + 1];
                    @let leg = legFor(stop.cityId, nextStop.cityId);
                    @let nextCity = cityFor(nextStop.cityId);
                    <div class="itin-line"></div>
                    <div class="itin-transit">
                      @if (leg) {
                        @for (seg of leg.segments; track $index; let sl = $last) {
                          <span class="itin-seg">{{ fmtSeg(seg) }}</span>
                          @if (!sl) { <span class="itin-chain">↓</span> }
                        }
                        @if (leg.segments.length > 1) {
                          <span class="itin-transit-total">Total: {{ fmtDur(totalMins(leg)) }}</span>
                        }
                      } @else {
                        <span class="itin-no-transit" i18n="@@aiplan.noTransit">Sin transporte definido</span>
                      }
                      @if (nextCity) {
                        <span class="itin-transit-dest">→ <app-flag-icon [flag]="nextCity.flag" [alt]="nextCity.name" [size]="16" /> {{ nextCity.name }}</span>
                      }
                    </div>
                    <div class="itin-line"></div>
                  } @else {
                    @let ret = legFor('__end__', '__end__');
                    @if (ret) {
                      <div class="itin-line"></div>
                      <div class="itin-transit itin-edge-transit">
                        <span class="itin-transit-tag" i18n="@@aiplan.return">Vuelta 🏠</span>
                        @for (seg of ret.segments; track $index; let sl = $last) {
                          <span class="itin-seg">{{ fmtSeg(seg) }}</span>
                          @if (!sl) { <span class="itin-chain">↓</span> }
                        }
                        @if (ret.segments.length > 1) {
                          <span class="itin-transit-total">Total: {{ fmtDur(totalMins(ret)) }}</span>
                        }
                      </div>
                    }
                  }
                }
              }
            </div>

            @if (firstPlanTripId()) {
              <div class="ai-plan-actions" style="margin-top:20px">
                <button class="btn-pill btn-primary ai-save-cta" type="button" (click)="planSaved.emit()"
                        i18n="@@firstplan.openEditor">Abrir mi plan</button>
              </div>
            } @else {
            <div style="margin-top:24px">
              <app-cost-settings [settings]="costSettings()" (settingsChange)="costSettings.set($event)" />
            </div>

            <div class="ai-plan-actions" style="margin-top:16px">
              @if (simpleView()) {
                <button class="btn-pill btn-outline" (click)="adjustOptions()" type="button"
                        i18n="@@aiplan.adjustSimpleBtn">✏️ Ajustar</button>
              }
              <button class="btn-pill btn-outline"
                      (click)="restart()"
                      type="button"
                      i18n="@@aiplan.restartBtn">↩ Volver a empezar</button>
              <button class="btn-pill btn-primary"
                      [class.ai-save-cta]="!saving()"
                      (click)="save()"
                      [disabled]="saving()"
                      type="button"
                      i18n="@@aiplan.saveBtn">💾 Guardar plan</button>
            </div>
            }
          }

          </div>

        }
      </div>

      @if (celebratingPlanReady()) {
        <div class="ai-plan-celebration" role="status" aria-live="polite">
          <div class="ai-plan-celebration-burst" aria-hidden="true">
            <span class="ai-plan-celebration-emoji">🎉</span>
            <span class="ai-plan-celebration-emoji">✈️</span>
            <span class="ai-plan-celebration-emoji">✨</span>
            <span class="ai-plan-celebration-emoji">🎊</span>
            <span class="ai-plan-celebration-emoji">🛫</span>
            <span class="ai-plan-celebration-emoji">🎉</span>
            <span class="ai-plan-celebration-emoji">✨</span>
            <span class="ai-plan-celebration-emoji">🎊</span>
          </div>
          <img class="ai-plan-celebration-gif" src="/ai-plan-ready.gif" alt="" aria-hidden="true" />
          <p class="ai-plan-celebration-message" i18n="@@aiplan.celebrationMessage">
            ¡Tu plan hecho por IA está terminado! Estos son los lugares que visitarás
          </p>
        </div>
      }

      @if (planSlideshowOpen()) {
        <app-plan-slideshow [items]="planSlideItems()" (closed)="planSlideshowOpen.set(false)" />
      }

      @if (activePreview(); as preview) {
        <div class="att-preview-backdrop" (click)="onAttHoverLeave()"></div>
        <app-attraction-preview-popover [attraction]="preview.attraction" [x]="preview.x" [y]="preview.y" />
      }

      @if (loading() || notifyConfirmVisible() || gameOpen()) {
        <div class="ai-loading-overlay">
          <div class="ai-loading-card" [class.ai-loading-card--game]="gameOpen()">
            @if (loading() && !notifyConfirmVisible()) {
              <div class="ai-loading-spinner"></div>
              <div class="ai-loading-title">{{ loadingMessage() }}</div>
              <div class="ai-loading-sub" i18n="@@aiplan.loadingSub">Esto puede tardar unos segundos…</div>
            }

            @if (planTakingLong() && !notifyConfirmVisible()) {
              <div class="companion-mascot plan-wait-mascot">
                <img class="companion-dog is-waiting" src="/Dog-waiting-1.png" alt="Asistente Miel" draggable="false" />
                <div class="companion-bubble">
                  <p class="companion-bubble-intro" i18n="@@aiplan.takingLongIntro">
                    Me estoy demorando en encontrar las atracciones correctas. Si quieres puedes esperar o te puedo avisar mediante las notificaciones cuando el plan ya esté listo.
                  </p>
                  <div class="companion-bubble-actions">
                    <button type="button" class="btn-pill btn-outline" (click)="waitForPlan()"
                            i18n="@@aiplan.takingLongPlay">🐾 Jugar con Miel mientras espero</button>
                    <button type="button" class="btn-pill btn-primary" (click)="notifyMeInstead()"
                            i18n="@@aiplan.takingLongNotify">Notificarme</button>
                  </div>
                </div>
              </div>
            }

            @if (gameOpen()) {
              @if (planReadyWhileGaming()) {
                <button type="button" class="btn-pill btn-primary ai-game-ready" (click)="viewReadyPlan()"
                        i18n="@@aiplan.gameReady">✨ ¡Tu plan está listo! Ver plan</button>
              }
              <tb-miel-runner [backdrop]="gameBackdrop()" />
            }

            @if (notifyConfirmVisible()) {
              <div class="companion-mascot plan-wait-mascot">
                <img class="companion-dog is-standing" src="/standing-black-dog.jpeg" alt="Asistente Miel" draggable="false" />
                <div class="companion-bubble">
                  <p class="companion-bubble-intro" i18n="@@aiplan.notifyConfirmText">
                    ¡Excelente! Puedes revisar los planes más visitados por otros usuarios mientras esperas. ¡Yo te llevo!
                  </p>
                  <div class="companion-bubble-actions">
                    <button type="button" class="btn-pill btn-primary" style="flex:1" (click)="confirmNotify()"
                            i18n="@@aiplan.notifyConfirmOk">Ok</button>
                  </div>
                </div>
              </div>
            }
          </div>
        </div>
      }

    </div>
  `
})
export class AiPlanningComponent implements OnInit, OnDestroy {
  protected readonly visibleHighlights = visibleHighlights;
  close     = output<void>();
  planSaved = output<void>();
  /** User confirmed the "Notificarme" hand-off — parent should close this overlay and take them to the landing page's featured-plans section (S2) to browse while they wait. */
  viewFeaturedTrips = output<void>();
  /**
   * Set when opened from "Mis Planes IA" (MyTripsComponent) to revisit a past
   * completed plan — jumps straight to Step 3 with the slideshow auto-playing,
   * the same experience as just having waited for a fresh /ai/plan response.
   */
  initialResult = input<AiPlanViewPayload | null>(null);
  /** Cities to pre-tick (`/ai-planning?city=paris,rome`, e.g. a visitor who signed up from a city guide). */
  initialCityIds = input<string[]>([]);

  readonly auth = inject(AuthService);
  /** Cost estimate inputs for the saved plan; origin starts at the user's profile city. */
  // Re-keyed only on the home place: a silent refresh or login replaces the whole user object,
  // which must not wipe the adults/children/comfort the user already picked.
  readonly costSettings = linkedSignal<number | null, CostSettings>({
    source: () => this.auth.currentUser()?.homePlace?.geonameId ?? null,
    computation: (_id, prev) => ({
      ...(prev?.value ?? DEFAULT_COST_SETTINGS),
      origin: this.auth.currentUser()?.homePlace ?? null,
    }),
  });
  private readonly api        = inject(ApiService);
  private readonly gameAssets = inject(GameAssetsService);
  private readonly tripSvc    = inject(TripService);
  private readonly savedPlans = inject(SavedPlansService);
  private readonly karmaModal = inject(KarmaModalService);
  private readonly locale     = inject(LocaleService);
  private readonly toast      = inject(ToastService);
  private readonly host       = inject(ElementRef<HTMLElement>);
  private readonly injector   = inject(Injector);

  /** A confirmation renders at the top of the card; on a phone that is above the viewport. Bring it in and focus it. */
  private readonly revealConfirm = effect(() => {
    if (!this.suggestConfirmPending() && !this.planConfirmPending()) return;
    afterNextRender(() => {
      const card = this.host.nativeElement.querySelector('.ai-confirm-charge-card') as HTMLElement | null;
      card?.scrollIntoView?.({ block: 'center' });
      card?.focus({ preventScroll: true });
    }, { injector: this.injector });
  });
  protected readonly karma    = inject(KarmaService);

  // ── F79 free first run. Display state only: the backend claims the gift and rejects a used one with 409. ──
  /** An undefined flag (backend predates F79) is false, so the screen behaves as before. */
  readonly firstRun = computed(() => this.auth.firstPlanAvailable());
  readonly firstPlanLoading = signal(false);
  /** Trip the server job saved; drives the first-run result view (the flag is already false by then). */
  readonly firstPlanTripId = signal<string | null>(null);
  readonly firstRunView = computed(() => this.firstRun() || this.firstPlanTripId() !== null);
  protected readonly MAX_CITIES_FIRST_RUN = 3;
  protected readonly firstRunLimitNote = $localize`:@@firstplan.limit3:Tres ciudades es el máximo para el primer plan gratis.`;

  step            = signal<Step>('preferences');
  loading         = signal(false);
  loadingMessage  = signal('');
  error           = signal<string | null>(null);
  suggestions     = signal<SuggestTripsResponse | null>(null);
  selectedOption  = signal<TripSuggestion | null>(null);
  generatedTrip   = signal<Trip | null>(null);
  /** The ai_plan_requests row backing generatedTrip(), if any — set by executePlan() on a fresh generation or by the initialResult effect when revisiting a past plan. Only save() deletes it (the plan became a real trip, so the pending row is redundant); a re-generation via executePlan() or an abandon via reset() just stop tracking it locally — the row itself stays in "Planes IA Pendientes" until the user saves it or discards it manually from that page. Null for a plan that never went through the async job (shouldn't happen in practice, but save() guards on it anyway). */
  currentAiPlanRequestId = signal<string | null>(null);
  /** True while save()'s upsert request is in flight — disables the "💾 Guardar plan" button so a double-click can't fire two saves. */
  saving = signal(false);
  /** Opened by the result's presentation pill (never automatically). */
  planSlideshowOpen = signal(false);
  /** True while the 2.6s celebration animation is playing after a plan finishes generating. */
  celebratingPlanReady = signal(false);
  /** F3: the result's presentation pill bounces until first opened (re-armed per generated plan). */
  presentationAttention = signal(false);
  /** Flips true once executePlan()'s request has been pending for AI_PLAN_LONG_WAIT_MS. */
  planTakingLong = signal(false);
  /** Shown after "Notificarme" is clicked — a hand-off message pointing the user at the featured plans while they wait. */
  notifyConfirmVisible = signal(false);
  /** F73 — the user chose to play while the plan generates. */
  readonly gameOpen = signal(false);
  /** The plan finished while the game was open: show a banner instead of covering the game. */
  readonly planReadyWhileGaming = signal(false);
  /** Task 12 — faded photos of the cities being planned behind the game (iconic list when none). */
  readonly gameBackdrop = computed(() => backdropImages(this.selectedOption()?.cityIds ?? []));
  private planSub: Subscription | null = null;
  private planTakingLongTimer: ReturnType<typeof setTimeout> | null = null;
  private celebrateTimer: ReturnType<typeof setTimeout> | null = null;
  private static readonly AI_PLAN_LONG_WAIT_MS = 7_000;

  preferences = signal('');
  protected readonly maxPreferencesChars = MAX_PREFERENCES_CHARS;
  protected readonly maxPlanTitleChars   = MAX_PLAN_TITLE_CHARS;
  readonly preferencesNearLimit = computed(
    () => this.preferences().length >= MAX_PREFERENCES_CHARS * PREFERENCES_WARN_RATIO,
  );
  duration    = signal<number | undefined>(undefined);
  budget      = signal('');
  startDate   = signal('');

  readonly selectedCategories = signal<AttractionCategory[]>([]);
  readonly allCategoryMeta = getAllCategories();

  // ── Step 1 mode (F79): cities picker or free text. Both inputs survive a switch; only the active one is sent. ──
  protected readonly MAX_CITIES_REGULAR = 10;
  protected readonly citiesLimitNote = $localize`:@@aiplan.citiesLimit:Puedes elegir hasta 10 ciudades.`;
  /** Avanzado always opens on Texto libre (F84); nothing is stored. */
  readonly aiMode = signal<AiMode>('text');
  readonly cities = signal<string[]>([]);

  // ── F84: Simple (one step, 9 Tokens) or Avanzado (options flow). Every visit opens on Simple. ──
  readonly aiFlow = signal<AiFlow>('simple');
  /** Simple form shown (the first run keeps its own card). */
  readonly simpleView = computed(() => !this.firstRunView() && this.aiFlow() === 'simple');
  /** One free-change session per flow: switching is locked once the session has spent. */
  readonly flowLocked = computed(() => this.planSessionId() !== null);
  /** Picked cities as the `{ id, name }` pairs the first-run and simple requests send. */
  private readonly namedCities = computed(() => this.cities().map(id => ({ id, name: this.cityFor(id)?.name ?? id })));
  /** The option the server will synthesize for the current Simple inputs (mirrored helper). */
  private readonly simpleOption = computed(() => citiesPlanOption(this.namedCities(), this.duration() ?? 0));
  /** A plan already ran in this session, so the Simple button shows the price of the next run. */
  readonly simpleRerun = computed(() => this.originalPlanOptions() !== null);

  setFlow(flow: AiFlow): void {
    if (this.flowLocked()) return;
    this.aiFlow.set(flow);
    if (flow === 'advanced') this.aiMode.set('text');
  }

  toggleFlow(): void {
    this.setFlow(this.aiFlow() === 'simple' ? 'advanced' : 'simple');
  }

  /** "Crear mi plan": synthesize the option, start a session if needed, then the usual plan() checks. */
  planSimple(): void {
    if (!this.canSuggest() || this.loading()) return;
    this.selectedOption.set(this.simpleOption());
    if (this.planSessionId() === null) {
      this.planSessionId.set(crypto.randomUUID());
      this.freeChangesUsed.set(0);
    }
    this.plan();
  }

  /** What the detector compares and the API receives for the active mode. */
  private readonly citiesActive = computed(() => this.firstRun() || this.aiFlow() === 'simple' || this.aiMode() === 'cities');
  private readonly activePreferences = computed(() => (this.citiesActive() ? '' : this.preferences()));
  private readonly activeCityIds = computed(() => (this.citiesActive() ? [...this.cities()].sort() : []));
  /** The backend rejects more than 60 days (§5.1, §5.5); block it here with a localized note instead. */
  protected readonly MAX_DAYS = 60;
  readonly citiesDaysNote = computed(() => {
    const n = this.cities().length, d = this.duration();
    if (d != null && d > this.MAX_DAYS) return $localize`:@@aiplan.daysMax:Puedes planear hasta 60 días`;
    return this.citiesActive() && d != null && d < n
      ? $localize`:@@aiplan.citiesDaysNote:Con ${n}:count: ciudades necesitas al menos ${n}:count: días`
      : null;
  });
  /**
   * What the backend hashes into the suggest queue's inputsHash (§5.1 "Queue hit"). Unchanged since the last
   * suggest → "Generar opciones" serves the queued options for free; changed → a new batch at 8 Tokens.
   */
  private readonly suggestInputsKey = computed(() =>
    JSON.stringify([this.buildPreferences(), this.duration() ?? null, this.budget(), this.citiesActive() ? this.activeCityIds() : []]));
  private readonly lastSuggestKey = signal<string | null>(null);
  readonly suggestCharged = computed(() => this.lastSuggestKey() !== null && this.lastSuggestKey() !== this.suggestInputsKey());

  readonly canSuggest = computed(() => {
    const d = this.duration();
    if (d != null && (d < 1 || d > this.MAX_DAYS)) return false;
    if (!this.citiesActive()) return !!this.preferences().trim();
    const n = this.cities().length;
    return n > 0 && d != null && d >= n;
  });

  setMode(mode: AiMode): void {
    this.aiMode.set(mode);
  }

  /**
   * Guards the constructor effect below so it only ever applies `initialResult`
   * once. A plain instance flag rather than a signal read: the effect used to
   * gate on `!this.generatedTrip()`, but reading a signal inside an effect makes
   * it a dependency — so restart()/reset() clearing generatedTrip() back to null
   * made the effect re-run and immediately restore the revisited plan (Step 3 +
   * fullscreen slideshow), making "↩ Volver a empezar" appear to do nothing.
   */
  private initialResultApplied = false;

  constructor() {
    // Component is created fresh each time (ShellComponent structurally toggles
    // it via @if), so this only ever needs to fire once per instance.
    effect(() => {
      const initial = this.initialResult();
      if (initial && !this.initialResultApplied) {
        this.initialResultApplied = true;
        // Preload the celebration GIF so it's ready when the celebration triggers
        new Image().src = '/ai-plan-ready.gif';
        this.generatedTrip.set(initial.result as Trip);
        this.currentAiPlanRequestId.set(initial.requestId);
        this.step.set('result');
        this.triggerPlanReadyCelebration();
        // Pre-fill the Step 1 form with whatever generated this plan, so
        // restart()/"↩ Volver a empezar" lands on a filled-in form instead of a
        // blank one — the user never typed these in *this* session (they came
        // straight here from a "Planes IA Pendientes" card), so restart()'s
        // usual "just keep what's already on the signals" approach has nothing
        // to keep unless we seed it here first.
        const params = initial.requestParams;
        if (params) {
          this.preferences.set(params.preferences ?? '');
          this.duration.set(params.duration);
          this.budget.set(params.budget ?? '');
          this.startDate.set(params.startDate ?? '');
          // F84: a simple-flow row reopens in Simple; older and advanced rows (no flow) in Avanzado.
          this.aiFlow.set(params.flow === 'simple' ? 'simple' : 'advanced');
          const ids = params.cities?.map(c => c.id) ?? params.cityIds;
          if (ids?.length) {
            this.cities.set(ids);
            if (params.flow !== 'simple') this.aiMode.set('cities');
          }
        }
      }
    }, { allowSignalWrites: true });
  }

  ngOnInit(): void {
    const ids = this.initialCityIds();
    if (ids.length) this.cities.set(ids.slice(0, this.firstRun() ? this.MAX_CITIES_FIRST_RUN : this.MAX_CITIES_REGULAR));
  }

  /**
   * F84: refill the form with this user's last inputs (the mode still resets to Simple). An effect, not ngOnInit:
   * on a refresh the user arrives after init. Not for the first run, a revisited plan, or over ?city= ids.
   */
  private lastInputsDone = false;
  private readonly lastInputsPrefill = effect(() => {
    if (this.lastInputsDone || !this.auth.isLoggedIn()) return;
    this.lastInputsDone = true;
    untracked(() => {
      const email = this.auth.currentUser()?.email;
      // A started session already owns the fields: never overwrite them.
      if (!email || this.firstRun() || this.initialResult() || this.planSessionId() !== null) return;
      const v = readAiLastInputs(email);
      if (!v) return;
      if (!this.initialCityIds().length) this.cities.set(v.cities.slice(0, this.MAX_CITIES_REGULAR));
      this.duration.set(v.duration);
      this.startDate.set(v.startDate ?? '');
      this.preferences.set(v.preferences ?? '');
      this.budget.set(v.budget ?? '');
      this.selectedCategories.set((v.categories ?? []) as AttractionCategory[]);
    });
  });

  private saveLastInputs(): void {
    const email = this.auth.currentUser()?.email;
    if (!email) return;
    writeAiLastInputs(email, {
      cities:      this.cities(),
      duration:    this.duration(),
      startDate:   this.startDate() || undefined,
      preferences: this.preferences() || undefined,
      budget:      this.budget() || undefined,
      categories:  this.selectedCategories(),
    });
  }

  /**
   * F79 city-guide sign-up (?city=): start today for 3 days, so "Crear mi plan gratis" works with one tap (both
   * stay editable). An effect, not ngOnInit: the gift flag can arrive after init (a session marker written before
   * F79 has no flag until the boot refresh lands). Runs once, before the first-run card renders its date picker.
   */
  private cityPrefillDone = false;
  private readonly cityPrefill = effect(() => {
    if (this.cityPrefillDone || !this.firstRun() || !this.initialCityIds().length) return;
    this.cityPrefillDone = true;
    untracked(() => {
      this.cities.set(this.initialCityIds().slice(0, this.MAX_CITIES_FIRST_RUN));
      if (this.duration() == null) this.duration.set(3);
      if (!this.startDate()) this.startDate.set(formatDMY(new Date()));
    });
  });

  /** "Crear mi plan gratis": POST /ai/first-plan; the job saves the trip, so success means it is already in the account. */
  startFirstPlan(): void {
    const duration = this.duration();
    if (this.firstPlanLoading() || !this.canSuggest() || duration == null) return;
    new Image().src = '/ai-plan-ready.gif';
    void this.gameAssets.preload();
    this.error.set(null);
    this.firstPlanLoading.set(true);
    this.loadingMessage.set($localize`:@@aiplan.loadingPlan:Creando tu plan de viaje 🗺️`);
    this.loading.set(true);
    this.clearPlanTakingLongTimer();
    this.planTakingLongTimer = setTimeout(() => this.planTakingLong.set(true), AiPlanningComponent.AI_PLAN_LONG_WAIT_MS);

    this.planSub = this.api.firstPlan({
      cities:      this.namedCities(),
      duration,
      startDate:   this.startDate() || undefined,
      preferences: this.buildPreferences() || undefined,
    }).subscribe({
      next: ({ tripId, title, stops, transits }) => {
        this.endFirstPlanWait();
        this.savedPlans.register({ id: tripId, name: title, savedAt: new Date().toISOString(), stops: stops as TripStop[], transits: transits as TransitLeg[] });
        this.tripSvc.restoreStops(stops as TripStop[], tripId, transits as TransitLeg[]);
        this.auth.setFirstPlanAvailable(false);
        this.generatedTrip.set({ title, stops, transits } as Trip);
        this.firstPlanTripId.set(tripId);
        this.step.set('result');
        if (this.gameOpen()) this.planReadyWhileGaming.set(true);
        else this.triggerPlanReadyCelebration();
      },
      error: err => {
        this.endFirstPlanWait();
        this.gameOpen.set(false);
        this.planReadyWhileGaming.set(false);
        if (err?.status === 409 && err?.error?.error === 'first_plan_used') {
          this.auth.setFirstPlanAvailable(false);
          this.toast.show($localize`:@@firstplan.alreadySaved:Tu primer plan ya está guardado en Mis viajes`);
          return;
        }
        // A failed run returns the gift on the server; mirror that so "Crear mi plan gratis" works as the retry.
        this.auth.setFirstPlanAvailable(true);
        // Always the localized message: the job's error text is internal and English.
        this.error.set($localize`:@@firstplan.failed:No pudimos crear tu plan. Inténtalo de nuevo.`);
      },
    });
  }

  private endFirstPlanWait(): void {
    this.clearPlanTakingLongTimer();
    this.planTakingLong.set(false);
    this.loading.set(false);
    this.firstPlanLoading.set(false);
  }

  toggleCategory(code: AttractionCategory): void {
    this.selectedCategories.update(prev =>
      prev.includes(code) ? prev.filter(c => c !== code) : [...prev, code]
    );
  }

  /** Cities mode sends only the interests sentence (the server writes the destinations itself). */
  private buildPreferences(): string {
    const base = this.activePreferences().trim();
    const cats = this.selectedCategories();
    if (cats.length === 0) return base;
    const labels = cats.map(c => getCategoryMeta()[c].label).join(', ');
    return base ? `${base}\nTipos de experiencia preferidos: ${labels}` : `Tipos de experiencia preferidos: ${labels}`;
  }

  // ── Session management ────────────────────────────────────────────────────
  /** UUID generated on each new suggest call; ties plan calls into a session. */
  planSessionId       = signal<string | null>(null);
  /**
   * Baseline from the last /suggest call (form values + first returned option).
   * Active from the very first suggest so the Step 1 bar is reactive immediately.
   * Replaced by originalPlanOptions once a plan is generated.
   */
  suggestBaseline     = signal<PlanSessionOptions | null>(null);
  /** Options from the last PAID plan call — authoritative baseline for plan 20% comparison. */
  originalPlanOptions = signal<PlanSessionOptions | null>(null);
  /** Number of free changes used so far in this session. */
  freeChangesUsed     = signal(0);

  // ── Post-plan change feedback ─────────────────────────────────────────────
  changeWarning   = signal<PlanChangeInfo | null>(null);
  changeCharged   = signal<PlanChangeInfo | null>(null);
  /** Pending confirmation: user must confirm a charged re-plan. */
  planConfirmPending = signal<{ reason: 'major_change' | 'limit_reached' } | null>(null);
  /** Pending confirmation: user must confirm re-suggest when plan will be charged. */
  suggestConfirmPending = signal<{ reason: 'major_change' | 'limit_reached' | 'new_batch' } | null>(null);

  // ── Step 1 live change preview ────────────────────────────────────────────
  /** Expose constant to template. */
  protected readonly FREE_CHANGE_LIMIT = FREE_CHANGE_LIMIT;
  /** Expose threshold to template. */
  protected readonly CHANGE_THRESHOLD_PCT = Math.round(CHANGE_THRESHOLD * 100);

  /**
   * Combined analysis for Step 1: actual change ratio + free changes remaining
   * + qualitative preview state. Always non-null — shown from the very first visit.
   *
   * Baseline priority: originalPlanOptions (post-plan, authoritative) →
   *                    suggestBaseline (post-suggest, set after first /suggest) →
   *                    null (no suggest yet → ratio 0, all slots free).
   *
   * Uses the stored selectedOption fields as a proxy so the comparison is driven
   * only by the editable form fields (preferences / duration / budget / startDate).
   */
  readonly planChangeAnalysis = computed<{
    ratio: number;
    freeRemaining: number;
    preview: 'free' | 'major_change' | 'limit_reached';
  }>(() => {
    const freeRemaining = Math.max(0, FREE_CHANGE_LIMIT - this.freeChangesUsed());
    const original = this.originalPlanOptions() ?? this.suggestBaseline();
    if (!original) {
      // No suggest yet — fresh state, 0% change, all slots available
      return { ratio: 0, freeRemaining, preview: 'free' };
    }
    // Simple: the server re-synthesizes the option from the new cities/days, so compare that one (F84).
    const opt = this.simpleView() ? this.simpleOption() : null;
    const cur: PlanSessionOptions = {
      selectedOptionTitle:      opt?.title ?? original.selectedOptionTitle,
      selectedOptionSummary:    opt?.summary ?? original.selectedOptionSummary,
      selectedOptionHighlights: opt?.highlights ?? original.selectedOptionHighlights,
      preferences:              this.activePreferences(),
      duration:                 this.duration() ?? 0,
      budget:                   this.budget(),
      startDate:                this.startDate(),
      cityIds:                  this.activeCityIds(),
    };
    const ratio = Math.round(planChangeRatio(original, cur) * 100);
    let preview: 'free' | 'major_change' | 'limit_reached';
    if (!isMinorChange(original, cur))                    preview = 'major_change';
    else if (this.freeChangesUsed() >= FREE_CHANGE_LIMIT) preview = 'limit_reached';
    else                                                  preview = 'free';
    return { ratio, freeRemaining, preview };
  });

  /** Width (0–100) for the change progress bar, capped at 100%. */
  readonly planChangeBarWidth = computed(() =>
    Math.min(this.planChangeAnalysis().ratio, 100),
  );

  private readonly transitMap = computed(() => {
    const map = new Map<string, TransitLeg>();
    for (const t of this.generatedTrip()?.transits ?? []) {
      map.set(`${t.fromCityId}|${t.toCityId}`, t);
    }
    return map;
  });

  /** Slideshow items for the auto-opened plan presentation — built from the generated trip's stops + transits. */
  protected readonly planSlideItems = computed<SlideshowItem[]>(() => {
    const trip = this.generatedTrip();
    if (!trip) return [];
    return buildPlanSlideshowItems(trip.stops, trip.transits ?? [], this.locale.current());
  });

  setDuration(val: string): void {
    const n = parseInt(val, 10);
    this.duration.set(isNaN(n) ? undefined : n);
  }

  /**
   * Called when user clicks "Generar opciones".
   * Validates the 20% change threshold against whichever baseline exists
   * (suggestBaseline after the first suggest, originalPlanOptions after a plan).
   * On a completely fresh start a new planSessionId is generated.
   */
  suggest(): void {
    if (!this.canSuggest()) return;

    const hasBaseline = !!(this.originalPlanOptions() ?? this.suggestBaseline());
    if (hasBaseline) {
      // Active session: validate change before re-suggesting (reuse computed)
      const preview = this.planChangeAnalysis().preview;
      if (preview === 'major_change') {
        this.suggestConfirmPending.set({ reason: 'major_change' });
        return;
      }
      if (preview === 'limit_reached') {
        this.suggestConfirmPending.set({ reason: 'limit_reached' });
        return;
      }
      if (this.suggestCharged()) {
        this.suggestConfirmPending.set({ reason: 'new_batch' });
        return;
      }
      // Minor change within free limit — proceed without confirmation
      this.executeSuggest('free');
    } else {
      // Fresh start: generate new session ID
      this.planSessionId.set(crypto.randomUUID());
      this.freeChangesUsed.set(0);
      this.executeSuggest('fresh');
    }
  }

  /**
   * Executes the actual /ai/suggest API call.
   * changeType drives how the suggest baseline and free-change counter are updated:
   *   'fresh'   — first suggest; counter was already reset; baseline is set for the first time
   *   'free'    — minor re-suggest; counter increments; baseline advances to new params
   *   'charged' — major/limit re-suggest confirmed by user; counter resets; baseline resets
   */
  executeSuggest(changeType: 'fresh' | 'free' | 'charged' = 'fresh'): void {
    this.suggestConfirmPending.set(null);
    this.loadingMessage.set($localize`:@@aiplan.loadingSuggest:Generando sugerencias ✨`);
    this.loading.set(true);
    this.error.set(null);
    const cityIds = this.aiMode() === 'cities' ? this.cities() : undefined;
    const inputsKey = this.suggestInputsKey();
    this.api.suggestTrips(this.buildPreferences(), this.duration(), this.budget() || undefined, this.planSessionId() ?? undefined, cityIds)
      .subscribe({
        next: res => {
          this.suggestions.set(res);
          // Preselect the first option so Step 2 opens with a valid choice
          // already highlighted (and "Generar plan completo" enabled) — the
          // user can still switch to the second option before continuing.
          this.selectedOption.set(res.options[0] ?? null);
          this.lastSuggestKey.set(inputsKey);
          this.saveLastInputs();
          this.loading.set(false);
          this.step.set('options');
          // Update suggest baseline so bar is reactive when user adjusts for re-suggest
          const firstOpt = res.options[0];
          if (firstOpt) {
            this.suggestBaseline.set({
              selectedOptionTitle:      firstOpt.title,
              selectedOptionSummary:    firstOpt.summary,
              selectedOptionHighlights: firstOpt.highlights,
              preferences:              this.activePreferences(),
              duration:                 this.duration() ?? 0,
              budget:                   this.budget(),
              startDate:                this.startDate(),
              cityIds:                  this.activeCityIds(),
            });
          }
          // Update free-change counter
          if (changeType === 'free')    this.freeChangesUsed.update(n => n + 1);
          if (changeType === 'charged') this.freeChangesUsed.set(0);
        },
        error: err => {
          this.loading.set(false);
          if (!this.karmaModal.handleKarmaError(err)) {
            // Never the server's raw text (a 500 says "Internal server error"); the balance refresh shows any refund.
            this.error.set($localize`:@@aiplan.suggestFailed:No pudimos generar las opciones. Inténtalo de nuevo.`);
          }
        },
      });
  }

  /** Called from the suggest confirm dialog — user accepted a charged re-suggest. */
  confirmSuggest(): void {
    // new_batch: the options cost 8 Tokens, but the plan change is still a free one.
    this.executeSuggest(this.suggestConfirmPending()?.reason === 'new_batch' ? 'free' : 'charged');
  }

  /**
   * Called when user clicks "Generar plan completo".
   * Pre-validates the 20% threshold on the frontend for UX, then either:
   * - Proceeds directly for new sessions or free minor changes.
   * - Shows a confirmation dialog for changes that will cost karma.
   */
  plan(): void {
    const opt = this.selectedOption();
    if (!opt) return;

    const originalOpts = this.originalPlanOptions();
    if (originalOpts) {
      const currentOpts = toSessionOptions({
        selectedOption: opt,
        preferences:    this.activePreferences(),
        duration:       this.duration(),
        budget:         this.budget() || undefined,
        startDate:      this.startDate() || undefined,
        cityIds:        this.activeCityIds(),
      });

      const minor = isMinorChange(originalOpts, currentOpts);
      const freeLeft = this.freeChangesUsed() < FREE_CHANGE_LIMIT;

      if (!minor) {
        // Major change — will be charged; ask for confirmation
        this.planConfirmPending.set({ reason: 'major_change' });
        return;
      }
      if (!freeLeft) {
        // Free limit exhausted — will be charged; ask for confirmation
        this.planConfirmPending.set({ reason: 'limit_reached' });
        return;
      }
      // Minor change within free limit — proceed without confirmation
    }

    this.executePlan();
  }

  /** Executes the actual /ai/plan API call. Called from plan() or confirm dialog. */
  executePlan(): void {
    const opt = this.selectedOption();
    if (!opt) return;

    // Preload the celebration GIF so it's ready when the plan finishes generating
    new Image().src = '/ai-plan-ready.gif';
    void this.gameAssets.preload(); // Miel Runner files, so "Jugar con Miel" opens without a wait (2026-10-25)

    this.planConfirmPending.set(null);
    this.changeWarning.set(null);
    this.changeCharged.set(null);
    this.planTakingLong.set(false);

    this.loadingMessage.set($localize`:@@aiplan.loadingPlan:Creando tu plan de viaje 🗺️`);
    this.loading.set(true);
    this.error.set(null);

    this.clearPlanTakingLongTimer();
    this.planTakingLongTimer = setTimeout(
      () => this.planTakingLong.set(true),
      AiPlanningComponent.AI_PLAN_LONG_WAIT_MS,
    );

    const request: PlanTripRequest = this.simpleView()
      ? {
          flow:          'simple',
          cities:        this.namedCities(),
          duration:      this.duration(),
          startDate:     this.startDate() || undefined,
          planSessionId: this.planSessionId() ?? undefined,
        }
      : {
          selectedOption: opt,
          preferences:    this.buildPreferences() || undefined,
          duration:       this.duration(),
          budget:         this.budget() || undefined,
          startDate:      this.startDate() || undefined,
          planSessionId:  this.planSessionId() ?? undefined,
          ...(this.aiMode() === 'cities' ? { cityIds: this.cities() } : {}),
        };
    // Saved as the run starts: "Notificarme" drops the poll, and those users are who need the inputs back.
    if (request.flow === 'simple') this.saveLastInputs();
    this.planSub = this.api.planTrip(request).subscribe({
      next: response => {
        this.clearPlanTakingLongTimer();
        this.planTakingLong.set(false);
        const { changeInfo, requestId, ...tripData } = response;
        // A re-generation (via "Ajustar preferencias", or generating fresh
        // after revisiting a past plan) inserts its own new ai_plan_requests
        // row rather than overwriting whatever this component was previously
        // tracking — the superseded row is intentionally left alone in
        // "Planes IA Pendientes" (Post-Implementation Rework, 2026-08-28):
        // pending rows should only disappear when the user explicitly saves
        // (see save() below) or discards them, never as a side effect of
        // generating another option. currentAiPlanRequestId just moves on to
        // track whichever generation is now on screen.
        this.generatedTrip.set(tripData as Trip);
        this.currentAiPlanRequestId.set(requestId ?? null);
        this.loading.set(false);
        this.step.set('result');
        // Celebrate, then bounce the presentation pill (F3 — no auto-open).
        // F73: never cover a running game — show the banner; "Ver plan" celebrates.
        if (this.gameOpen()) this.planReadyWhileGaming.set(true);
        else this.triggerPlanReadyCelebration();

        if (changeInfo) {
          this.handleChangeInfo(changeInfo);
        }
      },
      error: err => {
        this.clearPlanTakingLongTimer();
        this.planTakingLong.set(false);
        this.loading.set(false);
        this.gameOpen.set(false);
        this.planReadyWhileGaming.set(false);
        if (!this.karmaModal.handleKarmaError(err)) {
          this.error.set(err?.error?.error ?? 'Error al generar el plan');
        }
      },
    });
  }

  /** "🐾 Jugar con Miel mientras espero" — the poll keeps running; the game opens in the loading card. */
  waitForPlan(): void {
    this.planTakingLong.set(false);
    this.gameOpen.set(true);
  }

  /** Banner "Ver plan": closing the game destroys tb-miel-runner, which submits a running run. */
  viewReadyPlan(): void {
    this.gameOpen.set(false);
    this.planReadyWhileGaming.set(false);
    this.triggerPlanReadyCelebration();
  }

  /**
   * User chose "Notificarme" in the taking-long dog bubble — stops the frontend
   * poll and returns to a normal state. The backend keeps generating regardless
   * (background job, see manager repo's ai-plan-job.ts) and will notify the user
   * via the bell when it finishes, whether they're still on this screen or not.
   * Swaps the dog bubble for a hand-off message instead of dismissing the card
   * outright — confirmNotify() (the "Ok" button) is what actually closes it.
   */
  notifyMeInstead(): void {
    // A first run keeps going on the server, which holds the gift: stop offering it here (the next auth refresh corrects it).
    if (this.firstPlanLoading()) {
      this.firstPlanLoading.set(false);
      this.auth.setFirstPlanAvailable(false);
    }
    this.planSub?.unsubscribe();
    this.planSub = null;
    this.clearPlanTakingLongTimer();
    this.planTakingLong.set(false);
    this.loading.set(false);
    this.notifyConfirmVisible.set(true);
  }

  /** "Ok" on the post-Notificarme hand-off message — sends the user to browse the landing page's featured plans while they wait. */
  confirmNotify(): void {
    this.notifyConfirmVisible.set(false);
    this.viewFeaturedTrips.emit();
  }

  ngOnDestroy(): void {
    if (this.celebrateTimer) clearTimeout(this.celebrateTimer);
    if (this._hoverTimer) clearTimeout(this._hoverTimer);
    this.planSub?.unsubscribe();
    this.clearPlanTakingLongTimer();
  }

  openPresentation(): void {
    this.presentationAttention.set(false);
    this.planSlideshowOpen.set(true);
  }

  private triggerPlanReadyCelebration(): void {
    this.celebratingPlanReady.set(true);
    if (this.celebrateTimer) clearTimeout(this.celebrateTimer);
    this.celebrateTimer = setTimeout(() => {
      this.celebratingPlanReady.set(false);
      this.presentationAttention.set(true);
    }, AI_PLAN_CELEBRATE_MS);
  }

  private clearPlanTakingLongTimer(): void {
    if (this.planTakingLongTimer) {
      clearTimeout(this.planTakingLongTimer);
      this.planTakingLongTimer = null;
    }
  }

  /** Updates local session state from the backend's changeInfo response. */
  private handleChangeInfo(info: PlanChangeInfo): void {
    const currentOpt = this.selectedOption();
    if (info.type === 'new_session' || info.type === 'charged_change') {
      // Record new baseline and reset free counter
      if (currentOpt) {
        this.originalPlanOptions.set(toSessionOptions({
          selectedOption: currentOpt,
          preferences:    this.activePreferences(),
          duration:       this.duration(),
          budget:         this.budget() || undefined,
          startDate:      this.startDate() || undefined,
          cityIds:        this.activeCityIds(),
        }));
      }
      this.freeChangesUsed.set(0);
      if (info.type === 'charged_change') {
        this.changeCharged.set(info);
      }
    } else if (info.type === 'free_change') {
      this.freeChangesUsed.set(info.freeChangesUsed);
      this.changeWarning.set(info);
    }
  }

  /** Goes back to Step 1 (preferences) without resetting the session. */
  adjustOptions(): void {
    this.step.set('preferences');
    this.changeWarning.set(null);
    this.changeCharged.set(null);
    this.planConfirmPending.set(null);
    this.suggestConfirmPending.set(null);
  }

  updateSelectedOptionTitle(title: string): void {
    const capped = title.slice(0, MAX_PLAN_TITLE_CHARS);
    this.selectedOption.update(opt => (opt ? { ...opt, title: capped } : opt));
  }

  save(): void {
    const trip  = this.generatedTrip();
    const email = this.auth.currentUser()?.email;
    if (!trip || !email || this.saving()) return;
    this.saving.set(true);
    this.tripSvc.restoreStops(trip.stops, null, trip.transits ?? []);
    this.savedPlans.upsert(email, null, trip.title, trip.stops, trip.transits ?? [], {
      sourceAiPlanRequestId: this.currentAiPlanRequestId() ?? undefined,
      sourcePlanSessionId: this.planSessionId() ?? undefined,
      costSettings: this.costSettings(),
    })
      .subscribe({
        next: id => {
          // Record the server-assigned id so the editor recognizes this trip as
          // already saved (export button, "Guardar viaje" footer, autosave all
          // key off TripService.loadedPlanId()) instead of treating it as new.
          this.tripSvc.markAsLoadedPlan(id);
          // The plan is now a real trip — it no longer needs a "pending" entry
          // in Planes IA Pendientes. Fire-and-forget: a failed delete here just
          // leaves a harmless stale row the user can "Descartar" manually later
          // from that page (every row there — completed or failed — has its
          // own discard button).
          const requestId = this.currentAiPlanRequestId();
          if (requestId) {
            this.api.deleteAiPlanHistoryItem(requestId).subscribe({ next: () => {}, error: () => {} });
            this.currentAiPlanRequestId.set(null);
          }
          this.planSaved.emit();
        },
        error: err => {
          this.saving.set(false);
          this.karmaModal.handleKarmaError(err);
        },
      });
  }

  /**
   * Shared by reset() and restart(): clears the generated plan, the AI session
   * (planSessionId/baselines/free-change counter), and every change-tracking
   * banner/confirmation — everything EXCEPT the Step 1 form fields
   * (preferences/duration/budget/startDate/selectedCategories), which the two
   * callers handle differently.
   */
  private clearSession(): void {
    this.step.set('preferences');
    this.notifyConfirmVisible.set(false);
    this.gameOpen.set(false);
    this.planReadyWhileGaming.set(false);
    // The fullscreen slideshow overlay (opened by the result's presentation pill) reparents
    // itself on top of everything — leaving it open would hide Step 1 behind it
    // even after step is switched back to 'preferences'.
    this.planSlideshowOpen.set(false);
    this.presentationAttention.set(false);
    this.generatedTrip.set(null);
    // Abandons the current *view* of the result, not the underlying
    // ai_plan_requests row — that row stays put in "Planes IA Pendientes"
    // exactly like any other unsaved generation, removable only by an
    // explicit save() or a manual "Descartar" from that page (Post-
    // Implementation Rework, 2026-08-28). Just stop tracking it locally.
    this.currentAiPlanRequestId.set(null);
    this.suggestions.set(null);
    this.selectedOption.set(null);
    this.error.set(null);
    this.planSessionId.set(null);
    this.suggestBaseline.set(null);
    this.lastSuggestKey.set(null);
    this.originalPlanOptions.set(null);
    this.freeChangesUsed.set(0);
    this.changeWarning.set(null);
    this.changeCharged.set(null);
    this.planConfirmPending.set(null);
    this.suggestConfirmPending.set(null);
  }

  /** Full reset — also blanks the Step 1 form fields. */
  reset(): void {
    this.clearSession();
    this.preferences.set('');
    this.duration.set(undefined);
    this.budget.set('');
    this.startDate.set('');
    this.selectedCategories.set([]);
    this.cities.set([]);
  }

  /**
   * "↩ Volver a empezar" on the result step (Step 3): returns to Step 1 with
   * a clean session (new plan required, no stale karma/change tracking) but
   * keeps the Step 1 form fields exactly as the user left them, so they land
   * on a pre-filled form rather than a blank one.
   */
  restart(): void {
    this.clearSession();
  }

  legFor(from: string, to: string): TransitLeg | null {
    return this.transitMap().get(`${from}|${to}`) ?? null;
  }

  cityFor(cityId: string) {
    return WORLD_CITIES.find(c => c.id === cityId) ?? null;
  }

  protected readonly sortPlannedByDate = sortPlannedByDate;

  // Attraction preview card on the result rows (same behaviour as the shared plan view).
  protected readonly activePreview = signal<{ attraction: Attraction; x: number; y: number } | null>(null);
  private _hoverTimer: ReturnType<typeof setTimeout> | null = null;

  onAttHover(e: MouseEvent | FocusEvent, att: Attraction): void {
    if (this._hoverTimer) clearTimeout(this._hoverTimer);
    this._hoverTimer = setTimeout(() => {
      const { x, y } = previewCardPosition(e, { width: window.innerWidth, height: window.innerHeight });
      this.activePreview.set({ attraction: att, x, y });
    }, 150);
  }

  onAttHoverLeave(): void {
    if (this._hoverTimer) clearTimeout(this._hoverTimer);
    this._hoverTimer = null;
    this.activePreview.set(null);
  }

  onAttClick(e: MouseEvent, att: Attraction): void {
    if (!window.matchMedia('(hover: none)').matches) return;
    e.stopPropagation();
    if (this.activePreview()?.attraction.id === att.id) { // attFor() returns fresh copies per render
      this.activePreview.set(null);
      return;
    }
    const { x, y } = previewCardTapPosition(e.clientX, e.clientY, { width: window.innerWidth, height: window.innerHeight });
    this.activePreview.set({ attraction: att, x, y });
  }

  attFor(cityId: string, attractionId: string) {
    const city = this.cityFor(cityId);
    if (!city) return null;
    return getAttractions(city).find(a => a.id === attractionId) ?? findCuratedAttraction(cityId, attractionId) ?? null; // inactive entries still render in saved trips
  }

  shortDate(s: string): string {
    const p = s.split('/');
    return p.length >= 2 ? `${p[0]}/${p[1]}` : s;
  }

  computeMins(seg: TransitSegment): number {
    if (seg.departureDate && seg.departureTime && seg.arrivalDate && seg.arrivalTime) {
      const parse = (d: string, t: string) => {
        const [dd, mm, yyyy] = d.split('/').map(Number);
        const [hh, mi]       = t.split(':').map(Number);
        return new Date(yyyy, mm - 1, dd, hh ?? 0, mi ?? 0).getTime();
      };
      return Math.max(0, Math.round(
        (parse(seg.arrivalDate, seg.arrivalTime) - parse(seg.departureDate, seg.departureTime)) / 60000
      ));
    }
    return seg.durationMinutes ?? 0;
  }

  fmtDur(mins: number): string {
    const h = Math.floor(mins / 60), m = mins % 60;
    if (h > 0 && m > 0) return `${h}h ${m}m`;
    return h > 0 ? `${h}h` : `${m}m`;
  }

  fmtSeg(seg: TransitSegment): string {
    const icons: Record<TransitMode, string> = { flight: '✈️', train: '🚂', boat: '🚢', bus: '🚌', car: '🚗' };
    const icon = icons[seg.mode] ?? '🚀';
    let display: string;
    if (seg.departureDate && seg.departureTime && seg.arrivalDate && seg.arrivalTime) {
      const sameDay = seg.departureDate === seg.arrivalDate;
      const arr     = sameDay ? seg.arrivalTime : `${seg.arrivalDate} ${seg.arrivalTime}`;
      display = `${icon} ${seg.departureDate} ${seg.departureTime} → ${arr} (${this.fmtDur(this.computeMins(seg))})`;
    } else {
      display = `${icon} ${this.fmtDur(seg.durationMinutes ?? 0)}`;
    }
    return seg.notes ? `${display} · ${seg.notes}` : display;
  }

  totalMins(leg: TransitLeg): number {
    return leg.segments.reduce((sum, s) => sum + this.computeMins(s), 0);
  }

  protected plannedMinutes(planned: PlannedAttraction, att: Attraction): number {
    return plannedDurationMinutes(planned, att);
  }
}
