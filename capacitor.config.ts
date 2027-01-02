import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'dev.apenasgabs.pesae',
  appName: 'Pesaê',
  webDir: 'dist',
  server: {
    androidScheme: 'https'
  },
  plugins: {
    SystemBars: {
      insetsHandling: 'disable'
    },
    CapacitorUpdater: {
      autoUpdate: false
    },
    BluetoothLe: {
      displayStrings: {
        scanning: 'Procurando balança BLE...',
        cancel: 'Cancelar',
        availableDevices: 'Balanças disponíveis',
        noDeviceFound: 'Nenhuma balança encontrada'
      }
    },
    LocalNotifications: {
      iconColor: '#1D63ED'
    }
  }
};

export default config;
