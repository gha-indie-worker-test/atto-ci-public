// Trusted host adapter: bridge the sidecar lease API to the supervised dispatcher.
export function adaptDeliveryProvider(sidecar) {
  if(!sidecar||!['bindDeliveryConsumer','discoverOutbox','claimDelivery','completeDelivery'].every(k=>typeof sidecar[k]==='function'))throw Error('INVALID_DELIVERY_PROVIDER');
  return Object.freeze({bindConsumer:sidecar.bindDeliveryConsumer.bind(sidecar),discover:sidecar.discoverOutbox.bind(sidecar),claim:sidecar.claimDelivery.bind(sidecar),complete:sidecar.completeDelivery.bind(sidecar)});
}
