// Web facet of `cubicle.boxes`: registers `CubicleAccount` and `CubicleBox` pages and translations.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { thingPage } from "@earendil-works/pi-roam/v1/web";
import { CubicleAccount, CubicleBox, CubiclePreview, CubiclePreviewView } from "./contract.ts";
import { messages } from "./messages.ts";
import { AccountSettings } from "./web/account-settings.tsx";
import { BoxMake } from "./web/box-make.tsx";
import { BoxSettings } from "./web/box-settings.tsx";
import { CubicleLogo } from "./web/cubicle-logo.tsx";
import { PreviewMake } from "./web/preview-make.tsx";
import { PREVIEW_READ, PreviewScreen } from "./web/preview-view.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, CubicleAccount, {
		title: messages.message("accountTitle"),
		icon: CubicleLogo,
		views: [],
		configuration: true,
		settings: { component: AccountSettings },
	});
	thingPage(self, CubicleBox, {
		title: messages.message("boxTitle"),
		icon: CubicleLogo,
		views: [],
		configuration: true,
		make: { component: BoxMake },
		settings: { component: BoxSettings },
	});
	thingPage(self, CubiclePreview, {
		title: messages.message("previewTitle"),
		make: { component: PreviewMake },
		icon: CubicleLogo,
		views: [
			{
				id: CubiclePreviewView,
				title: messages.message("previewViewTitle"),
				area: "main",
				component: PreviewScreen,
				read: PREVIEW_READ,
				keepMounted: true,
			},
		],
	});
	self.contribute(Translations, messages.translations);
});
