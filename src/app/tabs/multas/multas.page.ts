import { Component, OnInit, OnDestroy, ChangeDetectorRef, inject } from '@angular/core';
import { Router, NavigationEnd } from '@angular/router';
import { IonContent } from '@ionic/angular';
import { Unsubscribe } from 'firebase/firestore';
import { Subscription, filter } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { MultasService } from '../../services/multas.service';
import { PagoDemo, PagosDemoService, errorPagoDemo } from '../../services/pagos-demo.service';
import { PagosService } from '../../services/pagos.service';
import { WebpayService } from '../../services/webpay-service';
import { Multa } from '../../models/multa.model';

@Component({
  selector: 'app-multas',
  standalone: true,
  templateUrl: './multas.page.html',
  styleUrls: ['./multas.page.scss'],
  imports: [IonContent],
})
export class MultasPage implements OnInit, OnDestroy {
  private cdr = inject(ChangeDetectorRef);
  private demo = inject(PagosDemoService);
  private webpay = inject(WebpayService);

  multas: Multa[] = [];
  demos: PagoDemo[] = [];
  errorDemo = '';
  mensaje = '';

  // Modal de pago (igual al de gastos comunes)
  modalAbierto = false;
  procesando = false;
  metodoSeleccionado: string | null = null;
  multaEnProceso: Multa | null = null;
  transferenciaEnviada = false;
  banco: any = null;
  referencia = '';

  private unsubDemo?: Unsubscribe;
  private unsubBanco?: Unsubscribe;
  private unsub: Unsubscribe | null = null;
  private navSub?: Subscription;

  constructor(
    private router: Router,
    private authService: AuthService,
    private multasService: MultasService,
    private pagosService: PagosService
  ) {}

  ngOnInit() {
    this.cargar();
    this.navSub = this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe((e) => {
        if (e.urlAfterRedirects.includes('/tabs/multas')) this.cargar();
      });
  }

  ngOnDestroy() {
    this.unsub?.();
    this.navSub?.unsubscribe();
    this.unsubDemo?.();
    this.unsubBanco?.();
  }

  private cargar() {
    this.unsub?.();
    this.unsubDemo?.();
    this.unsubBanco?.();
    this.demos = [];
    this.unsub = null;
    this.multas = [];
    this.cdr.markForCheck();

    const uid = this.authService.getCurrentUser()?.uid;
    if (!uid) return;

    this.unsubBanco = this.pagosService.escucharBanco(cuenta => {
      this.banco = cuenta;
      this.cdr.markForCheck();
    });

    this.unsubDemo = this.demo.escuchar(
      uid,
      lista => {
        this.demos = lista.filter(d => d.tipo === 'multa');
        this.cdr.markForCheck();
      },
      e => { this.errorDemo = errorPagoDemo(e); this.cdr.markForCheck(); }
    );

    this.unsub = this.multasService.escucharMisMultas(uid, (lista) => {
      this.multas = lista;
      this.cdr.markForCheck();
    });
  }

  get pendientes(): Multa[] {
    return this.multas.filter(m => m.estado === 'pendiente');
  }

  get pagadas(): Multa[] {
    return this.multas.filter(m => m.estado === 'pagada');
  }

  get totalPendiente(): number {
    return this.pendientes.reduce((suma, m) => suma + (m.monto || 0), 0);
  }

  get textoPendientes(): string {
    const n = this.pendientes.length;
    if (n === 0) return 'Sin multas pendientes';
    return n === 1 ? '1 multa pendiente' : `${n} multas pendientes`;
  }

  formatMonto(valor: number): string {
    return (valor || 0).toLocaleString('es-CL');
  }

  formatFecha(fecha: string): string {
    if (!fecha) return '-';
    const [y, m, d] = fecha.split('-');
    return `${d}/${m}/${y}`;
  }

  goBack() {
    this.router.navigateByUrl('/tabs/home');
  }

  /** Solicitud de transferencia asociada a una multa (si existe). */
  solicitudDe(multaId: string): PagoDemo | undefined {
    return this.demos.find(d => d.objetivo === multaId);
  }

  abrirModalPago(multa: Multa) {
    this.multaEnProceso = { ...multa };
    this.modalAbierto = true;
    this.metodoSeleccionado = 'Webpay';
    this.transferenciaEnviada = false;
    this.referencia = '';
    this.mensaje = '';
    this.procesando = false;
  }

  cerrarModal() {
    if (this.procesando) return;
    this.modalAbierto = false;
    this.metodoSeleccionado = null;
    this.multaEnProceso = null;
    this.transferenciaEnviada = false;
  }

  seleccionarMetodo(metodo: string) {
    this.metodoSeleccionado = metodo;
  }

  async copiarBanco(cuenta: Record<string, string>) {
    const texto =
      `Titular: ${cuenta['titular']}\n` +
      `RUT: ${cuenta['rut']}\n` +
      `Banco: ${cuenta['banco']}\n` +
      `Tipo: ${cuenta['tipo']}\n` +
      `Cuenta: ${cuenta['cuenta']}\n` +
      `Correo: ${cuenta['correo']}`;
    try {
      if (!navigator.clipboard) throw new Error('Portapapeles no disponible');
      await navigator.clipboard.writeText(texto);
      this.mensaje = 'Datos bancarios copiados.';
    } catch {
      this.mensaje = 'No se pudo copiar. Selecciona y copia los datos manualmente.';
    }
    this.cdr.markForCheck();
  }

  async confirmarPago() {
    const multa = this.multaEnProceso;
    if (!multa || this.procesando) return;

    if (this.metodoSeleccionado === 'Webpay') {
      this.procesando = true;
      this.mensaje = '';
      try {
        await this.webpay.pagar('multa', multa.id);
      } catch (e) {
        this.procesando = false;
        this.mensaje = e instanceof Error ? e.message : 'No se pudo iniciar el pago.';
        this.cdr.markForCheck();
      }
      return;
    }

    if (this.metodoSeleccionado !== 'Transferencia') return;

    this.procesando = true;
    this.mensaje = '';
    try {
      const concepto = await this.demo.concepto('multa', multa.id);
      if (concepto.monto !== multa.monto) {
        throw new Error('El cobro cambió. Cierra y vuelve a abrir el pago.');
      }
      const resultado = await this.demo.registrar(
        concepto, 'Transferencia demo', 'en_revision', this.referencia
      );
      this.transferenciaEnviada = true;
      this.mensaje = resultado.estado === 'en_revision'
        ? 'Solicitud enviada al administrador.'
        : resultado.estado === 'rechazado'
          ? 'La solicitud anterior fue rechazada. Puedes volver a intentarlo.'
          : 'Esta multa ya tiene un pago aprobado.';
    } catch (e) {
      this.mensaje = errorPagoDemo(e);
    } finally {
      this.procesando = false;
      this.cdr.markForCheck();
    }
  }
}