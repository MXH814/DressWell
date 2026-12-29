import { Controller } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { config, memberModel } from '../config';
import { Db } from '../db';
import { Api, Call, Input } from '../http/contract';
import { found } from '../http/errors';
import { recognizeGarment } from '../stylist.generated';
import { imageRef, ownedImage, Storage } from './storage';

@Controller()
export class AssetsController {
  constructor(private readonly db: Db, private readonly storage: Storage) {}

  @Api('createImageUpload')
  async create(@Input() req: Call<'createImageUpload'>) {
    const { actor, body } = req;
    const { id } = await this.db.write(req, async tx => {
      const id = randomUUID();
      return tx.imageAsset.create({
        data: {
          id, ownerUserId: actor.userId, assetGroupId: id, variantType: 'original',
          sourceType: body.sourceType, mimeType: body.contentType, sizeBytes: body.sizeBytes,
          bucketGroup: 'user_photos', bucketName: config.bucket, uploadStatus: 'pending_upload',
          objectKey: 'users/' + actor.authUserId + '/' + id,
        },
        select: { id: true },
      });
    });
    return this.storage.issue(found(await this.db.imageAsset.findFirst({
      where: { id, ownerUserId: actor.userId, deletedAt: null },
    })));
  }

  @Api('completeImageUpload')
  async complete(@Input() { actor, path }: Call<'completeImageUpload'>) {
    const where = { id: path.assetId, ownerUserId: actor.userId, bucketName: config.bucket, deletedAt: null };
    const asset = found(await this.db.imageAsset.findFirst({ where }));
    if (asset.uploadStatus !== 'uploaded') {
      await this.storage.confirm(asset, actor);
      await this.db.imageAsset.update({ where, data: { uploadStatus: 'uploaded' } });
    }
    return { assetId: asset.id, uploadStatus: 'uploaded', imageRef: imageRef(asset.id) };
  }

  @Api('recognizeGarment')
  async recognize(@Input() { actor, token, body }: Call<'recognizeGarment'>) {
    const asset = await ownedImage(this.db, actor.userId, body.assetId, 'wardrobe_photo');
    return { garment: await recognizeGarment(memberModel(actor.role, token, 'vision'), asset, () => this.storage.readPhoto(asset, actor)) };
  }

  @Api('signImageReads')
  sign(@Input() { body }: Call<'signImageReads'>) {
    return { items: body.assetIds.map(imageRef) };
  }
}
