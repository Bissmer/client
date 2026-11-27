import type { CapacitorConfig } from '@capacitor/cli';

const hostname = process.env.VITE_APP_HOSTNAME || 'redtf.org';

const config: CapacitorConfig = {
	appId: 'org.redtf.app',
	appName: 're:DTF',
	webDir: 'build',
	server: {
		androidScheme: 'https',
		hostname
	},
	plugins: {
		// «Назад» ведёт плагин NativeBack: ему нужен ход системного жеста
		App: {
			disableBackButtonHandler: true
		},
		CapacitorUpdater: {
			autoUpdate: 'off',
			statsUrl: '',
			resetWhenUpdate: true,
			autoDeleteFailed: true,
			...(process.env.CAPGO_PUBLIC_KEY ? { publicKey: process.env.CAPGO_PUBLIC_KEY } : {})
		},
		SplashScreen: {
			launchAutoHide: false
		},
		Keyboard: {
			resize: 'body',
			resizeOnFullScreen: true
		},
		// Пуш при открытом приложении не показываем: колокольчик и так обновляется по сокету
		PushNotifications: {
			presentationOptions: []
		}
	}
};

export default config;
