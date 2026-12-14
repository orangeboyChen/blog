/// <reference types="astro/client" />
/// <reference path="../.astro/types.d.ts" />

declare namespace Astro {
	interface ClientDirectives {
		"client:after-navigation"?: boolean;
	}
}
