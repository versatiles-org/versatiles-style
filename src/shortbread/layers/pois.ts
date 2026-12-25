import type { LayerContext } from '../context.js';
import * as b from '../../dsl/index.js';
import { poiPaint, type PoiCategories, type PoiCategory } from '../../cartography/index.js';

// Point-of-interest icons. All share a common base style (the old `poi-*` rule) and add an
// icon `match` expression keyed on the relevant OSM tag (`highway` and `office` each carry a
// single Shortbread value, so their match has one entry).

/**
 * The icon of each value of an OSM key. The list has `value:icon`, or only the value where the icon has the same
 * name. `other` is the icon of every value not listed, by default the generic "point of interest".
 */
const iconMatch = (key: string, list: string, other = 'base:transport-information'): unknown[] => [
	'match',
	['get', key],
	...list.split(' ').flatMap((entry) => {
		const [value, icon = value] = entry.split(':');
		return [value, icon === '?' ? WORSHIP : `base:${icon.includes('-') ? '' : 'icon-'}${icon}`];
	}),
	other,
];

const WORSHIP = iconMatch(
	'religion',
	'christian:latin_cross muslim:star_and_crescent jewish:star_of_david buddhist:dharma_wheel ' +
		'hindu:om sikh:khanda taoist:yin_yang',
	'base:icon-person_kneeling_and_praying' // religion missing or unrecognized
);

/** The POI layers, one per OSM key: the icons of its values by colour category, and what the rest get. */
const POIS: Record<string, { icons: PoiCategories; otherIcon?: string; other?: PoiCategory }> = {
	amenity: {
		icons: {
			'':
				'atm bank bench bicycle_rental:bicycle_share car_rental car_sharing:car_rental car_wash ' +
				'college community_centre:community courthouse:justice drinking_water embassy fire_station ' +
				'fountain fuel:fuel_pump grave_yard:cemetery hunting_stand place_of_worship:? ' +
				'police:police_officer post_box:postbox post_office:post prison public_building:town_hall ' +
				'recycling school shelter telephone toilets:restrooms townhall:town_hall university:college ' +
				'vending_machine waste_basket',
			Food: 'bar biergarten:beer_mug cafe fast_food food_court:restaurant pub:pint_glass restaurant',
			Shop: 'marketplace',
			Health: 'clinic:doctor dentist doctors:doctor hospital nursing_home pharmacy:pill veterinary',
			Culture: 'arts_centre:art_gallery cinema library nightclub theatre:theater',
		},
	},
	leisure: {
		icons: {
			Nature:
				'dog_park:dog golf_course:golf ice_rink pitch playground:seesaw stadium swimming_pool:swimming water_park',
		},
		otherIcon: 'base:icon-sports',
		other: 'Nature',
	},
	tourism: {
		icons: {
			'':
				'alpine_hut:chalet bed_and_breakfast:lodging chalet guest_house:lodging hostel:lodging ' +
				'hotel:lodging information:transport-information motel:lodging',
			Culture: 'artwork theme_park:amusement_park viewpoint zoo',
			Nature: 'camp_site:campsite caravan_site:caravan picnic_site',
		},
		other: 'Culture',
	},
	shop: {
		icons: {
			Shop:
				'alcohol:alcohol_shop bakery beauty beverages books butcher chemist:tube_and_toothbrush ' +
				'clothes doityourself:do_it_yourself dry_cleaning florist furniture ' +
				'garden_centre:garden_center general:shop gift greengrocer hairdresser:scissors_and_comb ' +
				'hardware jewelry:ring kiosk:newspaper laundry newsagent optician outdoor shoes sports ' +
				'stationery toys:rocking_horse travel_agency:travel_agent video',
		},
		otherIcon: 'base:icon-shop',
		other: 'Shop',
	},
	man_made: {
		icons: {
			'':
				'lighthouse surveillance tower:observation_tower wastewater_plant:wastewater ' +
				'water_well:drinking_water water_works:waterworks watermill windmill',
		},
	},
	historic: {
		icons: {
			Culture: 'castle monument wayside_shrine:shrine',
		},
		otherIcon: 'base:icon-historic',
		other: 'Culture',
	},
	emergency: {
		icons: {
			'': 'fire_hydrant:hydrant phone:emergency_phone',
			Health: 'defibrillator',
		},
		otherIcon: '',
	},
	highway: {
		icons: {
			'': 'emergency_access_point:emergency_access',
		},
		otherIcon: '',
	},
	office: {
		icons: {
			'': 'diplomatic:embassy',
		},
		otherIcon: '',
	},
};

// The icon match expressions. Frozen: each is attached to its POI layer by reference, so one object is shared
// by every style the process builds.
const LAYERS = Object.entries(POIS).map(
	([key, { icons, other, otherIcon }]) =>
		[key, icons, other, b.deepFreeze(iconMatch(key, Object.values(icons).join(' '), otherIcon))] as const
);

export function* pois(ctx: LayerContext): Generator<b.TaggedLayer> {
	for (const [key, icons, other, image] of LAYERS) {
		yield b.symbol('poi-' + key, {
			sourceLayer: 'pois',
			filter: ['to-boolean', ['get', key]],
			minzoom: 14, // Shortbread `pois` appear at z14 (matches OSM Bright poi layers)
			iconSize: { base: 2, stops: { 16: 0.4, 20: 1.2 } },
			...poiPaint(ctx, key, icons, other),
			// Name label under the icon, which fades in at z18 or later (`poiPaint`). `text-size` is 0 at z17 and below, so
			// the label adds no collision box at mid zoom (only icons compete there), and an empty name
			// renders nothing. `textOptional` keeps the icon visible even when the label can't be placed.
			text: ctx.nameField,
			size: { 17: 0, 18: 11, 22: 13 },
			textAnchor: 'top',
			textOffset: [0, 1.2],
			textOptional: true,
			symbolPlacement: 'point',
			iconOptional: true,
			textHaloColor: ctx.bg, // OSM Bright POI halos are opaque (≈ white in light mode)
			image,
			group: 'pois',
		});
	}
}
