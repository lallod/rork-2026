for await (const data of new globalThis.EventManager()) {
  if (data && data.event_type !== 'Log') console.log('B01_EDGE_EVENT ' + JSON.stringify(data));
}
