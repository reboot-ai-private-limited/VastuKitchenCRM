import type { Router } from 'express';
import { SettingsReader } from './application/services/settingsReader.js';
import {
  ListSettingsUseCase,
  ResetSettingUseCase,
  UpdateSettingsUseCase,
} from './application/usecases/settings.usecases.js';
import { ProductTypeService } from './application/usecases/productTypes.usecases.js';
import { CountryService } from './application/usecases/countries.usecases.js';
import { MongoCountryRepository } from './infrastructure/mongoCountry.adapter.js';
import { buildCountriesRouter } from './interface/countries.route.js';
import { MongoProductTypeRepository } from './infrastructure/mongoProductType.adapter.js';
import { buildProductTypesRouter } from './interface/productTypes.route.js';
import { SETTINGS } from './domain/settings.registry.js';
import { MongoSettingRepository } from './infrastructure/mongoSetting.adapter.js';
import {
  makeListSettings,
  makeResetSetting,
  makeUpdateSettings,
  type IsSuperAdmin,
} from './interface/settings.controller.js';
import { buildSettingsRouter } from './interface/settings.route.js';
import type { SettingsAdminPublicContract } from './settings.public.js';

export interface SettingsContainer {
  contract: SettingsAdminPublicContract;
  buildRouter: () => Router;
  productTypes: Pick<ProductTypeService, 'list' | 'assertKnown'>;
  buildProductTypesRouter: () => Router;
  countries: Pick<CountryService, 'list'>;
  buildCountriesRouter: () => Router;
}

export function buildSettingsContainer(isSuperAdmin: IsSuperAdmin = async () => false): SettingsContainer {
  const repo = new MongoSettingRepository();
  const reader = new SettingsReader(repo, SETTINGS);
  const list = new ListSettingsUseCase(reader, SETTINGS);
  const update = new UpdateSettingsUseCase(repo, reader, SETTINGS, list);

  const productTypes = new ProductTypeService(new MongoProductTypeRepository());

  const countries = new CountryService(new MongoCountryRepository());

  return {
    countries,
    buildCountriesRouter: () => buildCountriesRouter(countries),
    productTypes,
    buildProductTypesRouter: () => buildProductTypesRouter(productTypes),
    contract: {
      get: (key) => reader.get(key),
      listAll: () => list.execute(),
      updateValues: (actorId, values) => update.execute(actorId, values),
    },
    buildRouter: () =>
      buildSettingsRouter({
        list: makeListSettings(list, isSuperAdmin),
        update: makeUpdateSettings(update, isSuperAdmin),
        reset: makeResetSetting(new ResetSettingUseCase(repo, reader, list, SETTINGS), isSuperAdmin),
      }),
  };
}
