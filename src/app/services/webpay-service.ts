import { Injectable } from '@angular/core';
import { getAuth } from 'firebase/auth';
import { firebaseApp } from '../core/firebase';
import { environment } from '../../environments/environment';

export type TipoPago = 'gasto' | 'multa' | 'reserva';

@Injectable({ providedIn: 'root' })
export class WebpayService {
  async pagar(tipo: TipoPago, id?: string): Promise<void> {
    const user = getAuth(firebaseApp).currentUser;
    if (!user) throw new Error('Inicia sesión para pagar.');
    const idToken = await user.getIdToken();

    const body: Record<string, string> = { tipo };
    if (tipo === 'multa' && id) body['multaId'] = id;
    if (tipo === 'reserva' && id) body['reservaId'] = id;

    const resp = await fetch(`${environment.webpayApi}/api/iniciar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify(body),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data.error || 'No se pudo iniciar el pago.');

    const form = document.createElement('form');
    form.method = 'POST';
    form.action = data.url;
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = 'token_ws';
    input.value = data.token;
    form.appendChild(input);
    document.body.appendChild(form);
    form.submit();
  }

  /** Lee ?estado=... al volver de Webpay y limpia la URL. */
  leerResultado(): { mensaje: string; color: string } | null {
    const p = new URLSearchParams(window.location.search);
    const estado = p.get('estado');
    if (!estado) return null;
    history.replaceState(null, '', window.location.pathname);
    switch (estado) {
      case 'ok': return { mensaje: `Pago aprobado. Comprobante ${p.get('c') || ''}`.trim(), color: 'success' };
      case 'cancelado': return { mensaje: 'Cancelaste el pago.', color: 'warning' };
      case 'rechazado': return { mensaje: 'El pago fue rechazado.', color: 'danger' };
      default: return { mensaje: 'Ocurrió un error con el pago.', color: 'danger' };
    }
  }
}