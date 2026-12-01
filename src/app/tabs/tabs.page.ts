import { Component, OnInit, inject } from '@angular/core';
import { IonTabs, IonTabBar, IonTabButton, IonLabel, ToastController } from '@ionic/angular';
import { NotificacionesService } from '../services/notificaciones.service';
import { WebpayService } from '../services/webpay-service';

@Component({
  selector: 'app-tabs',
  standalone: true,
  templateUrl: './tabs.page.html',
  styleUrls: ['./tabs.page.scss'],
  imports: [IonTabs, IonTabBar, IonTabButton, IonLabel],
})
export class TabsPage implements OnInit {
  private notif = inject(NotificacionesService);
  private webpay = inject(WebpayService);
  private toast = inject(ToastController);
  avisosPendientes = this.notif.sinLeer;

  async ngOnInit() {
    const r = this.webpay.leerResultado();
    if (!r) return;
    const t = await this.toast.create({ message: r.mensaje, color: r.color, duration: 4000 });
    await t.present();
  }
}