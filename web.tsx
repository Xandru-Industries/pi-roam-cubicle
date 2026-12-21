// Web facet of `cubicle.boxes`: registers `CubicleAccount` and `CubicleBox` pages and translations.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { thingPage } from "@earendil-works/pi-roam/v1/web";
import { AccountSettings } from "./account-settings.tsx";
import { BoxMake } from "./box-make.tsx";
import { BoxSettings } from "./box-settings.tsx";
import { CubicleAccount, CubicleBox } from "./contract.ts";
import { CubicleLogo } from "./cubicle-logo.tsx";
import { messages } from "./messages.ts";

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
	self.contribute(Translations, messages.translations);
});
