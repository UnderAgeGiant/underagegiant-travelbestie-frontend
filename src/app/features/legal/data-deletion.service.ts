import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, of } from 'rxjs';
import { environment } from '../../../environments/environment';

/** Body of `POST /data-deletion-requests` (contracts §20.1). */
export interface DataDeletionRequestBody {
  email: string;
  username?: string;
  instagramUsername?: string;
  scope: 'account' | 'instagram';
  comments?: string;
  turnstileToken: string;
}

@Injectable({ providedIn: 'root' })
export class DataDeletionService {
  private readonly http = inject(HttpClient);

  submit(body: DataDeletionRequestBody): Observable<{ ok: true }> {
    if (environment.useMocks) return of({ ok: true });
    return this.http.post<{ ok: true }>(`${environment.apiUrl}/data-deletion-requests`, body);
  }
}
