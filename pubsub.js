const {PubSub} = require('@google-cloud/pubsub')

// Each subscription may carry Cloud Build messages or registry push messages
// (Artifact Registry / Container Registry "gcr" topic); the payload says which.
module.exports = async function ({emitter, state}) {
    if (process.env.PULLUP_PUBSUB) {
        let config = getConfig();
        state.pubsub = {config};
        const pubsub = new PubSub();
        for (let subName of config.subNames) {
            // Only the first subscription may be created, on PULLUP_PUBSUB_TOPIC.
            let topic = subName === config.subNames[0] && config.autoSubscribe ? config.topic : null;
            let subscription;
            try {
                subscription = await subscribe(pubsub, subName, topic);
            } catch (err) {
                console.error(`pubsub: cannot use subscription ${subName}:`, err.message);
                continue;
            }
            subscription.on('message', message => handleMessage(emitter, message));
            subscription.on('error', err => console.error(`pubsub ${subName}:`, err));
            console.log(`pubsub: waiting on messages on ${subName}`);
        }
    }
}

function getConfig() {
    return {
        subNames: (process.env.PULLUP_PUBSUB_SUBSCRIPTION || 'docker-pullup')
            .split(/[\s,]+/).filter(Boolean),
        topic: process.env.PULLUP_PUBSUB_TOPIC || 'cloud-builds',
        autoSubscribe: process.env.PULLUP_PUBSUB_AUTOSUBSCRIBE !== 'no'
    };
}

async function subscribe(pubsub, subName, topic) {
    let subscription = pubsub.subscription(subName);
    let [exists] = await subscription.exists();
    if (!exists) {
        if (!topic) throw new Error('subscription does not exist');
        [subscription] = await pubsub.createSubscription(topic, subName);
    }
    return subscription;
}

function handleMessage(emitter, message) {
    message.ack();
    let data;
    try {
        data = JSON.parse(message.data);
    } catch (err) {
        return console.error('pubsub: unparseable message:', err.message);
    }
    let {pushes, buildStatus} = parseMessage(message.attributes || {}, data);
    for (let {tag, digest, source} of pushes) {
        console.log(`pubsub push (${source}):`, tag, digest);
        emitter.emit('push', {tag, digest});
    }
    if (buildStatus) emitter.emit('build_' + buildStatus.toLowerCase(), data.images);
}

/**
 * Turn one Pub/Sub message into pushes ({tag, digest, source}).
 * - Cloud Build: attribute `status`; on SUCCESS, data.results.images lists
 *   {name, digest}. Other statuses are reported as buildStatus.
 * - Registry push: data {action, tag, digest}, digest as `repo@sha256:...`.
 *   Only tagged INSERTs count; untagged ones are e.g. multi-arch child manifests.
 */
function parseMessage(attributes, data) {
    let {status} = attributes;
    if (status) {
        let images = (data.results && data.results.images) || [];
        if (status !== 'SUCCESS' || !images.length) return {pushes: [], buildStatus: status};
        let pushes = images
            .filter(({name, digest}) => name && digest)
            .map(({name, digest}) => ({tag: name, digest, source: 'cloud build'}));
        return {pushes};
    }
    if (data.action === 'INSERT' && data.tag && data.digest) {
        let digest = data.digest.split('@').pop();
        return {pushes: [{tag: data.tag, digest, source: 'registry'}]};
    }
    return {pushes: []};
}

module.exports.parseMessage = parseMessage;
