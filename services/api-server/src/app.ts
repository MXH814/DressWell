import { Controller, Get, Module } from '@nestjs/common';
import { APP_INTERCEPTOR, NestFactory } from '@nestjs/core';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AssetsController } from './assets/assets.controller';
import { Storage } from './assets/storage';
import { config } from './config';
import { AdvisorController } from './advisor.controller';
import { Db } from './db';
import { ApiInterceptor } from './http/api.interceptor';
import { Api, Schema } from './http/contract';
import { ApiErrors, unavailable } from './http/errors';
import { AuthController, Identity } from './identity/auth';
import { WardrobeController } from './wardrobe/wardrobe.controller';
import { CandidatesController } from './candidates/candidates.controller';
import { OutfitsController } from './outfits/outfits.controller';
import { CatalogController } from './catalog/catalog.controller';
import { PricesController } from './pricing/prices.controller';

function exampleImage(name: string) {
  return 'data:image/webp;base64,' + readFileSync(join(__dirname, '../examples', name + '.webp')).toString('base64');
}

@Controller()
class PublicController {
  constructor(private readonly db: Db) {}

  private readonly examples: Schema['PublicExampleList'] = {
    items: [{
      exampleId: 'everyday-denim', title: '衬衫和牛仔裤', occasion: '日常',
      slots: [
        { position: 'top', title: '衬衫', imageUrl: exampleImage('shirt') },
        { position: 'bottom', title: '牛仔裤', imageUrl: exampleImage('jeans') },
        { position: 'shoes', title: '运动鞋', imageUrl: exampleImage('sneakers') },
      ],
    }],
  };

  @Api('listPublicExamples') list() { return this.examples; }

  @Get('health') health() { return { status: 'ok', service: 'dresswell-api' }; }

  @Get('health/ready')
  async ready() {
    const headers = { apikey: config.service, Authorization: 'Bearer ' + config.service };
    const check = async (path: string) => {
      const res = await fetch(config.supabase + path, { headers, signal: AbortSignal.timeout(3000) });
      if (!res.ok) unavailable();
      return res.json();
    };
    const [, , bucket] = await Promise.all([
      this.db.user.findFirst({ select: { role: true } }),
      check('/auth/v1/settings'),
      check('/storage/v1/bucket/' + config.bucket),
    ]);
    if (bucket.public !== false) unavailable();
    return {
      status: 'ready', database: { provider: 'postgresql', connected: true },
      auth: { provider: 'supabase', configured: true },
      storage: { provider: 'supabase', userPhotosBucket: config.bucket },
    };
  }
}

@Module({
  controllers: [
    PublicController, AdvisorController, AuthController, AssetsController, WardrobeController, CandidatesController,
    OutfitsController, CatalogController, PricesController,
  ],
  providers: [Db, Identity, Storage, { provide: APP_INTERCEPTOR, useClass: ApiInterceptor }],
})
class AppModule {}

export async function createApp() {
  const app = await NestFactory.create(AppModule, { logger: ['warn', 'error'], abortOnError: false });
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new ApiErrors());
  return app;
}
