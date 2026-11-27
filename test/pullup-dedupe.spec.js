jest.mock('pshell', () => {
    const pshell = jest.fn();
    pshell.options = {};
    return pshell;
});
const pshell = require('pshell');
const EventEmitter = require('events');
const pullup = require('../pullup');

const TAG = 'registry.example.com/myapp:v1';

function setup(repoSha) {
    let finishUpdate;
    pshell.mockReset();
    pshell.mockImplementation(() => new Promise(r => finishUpdate = r));
    const docker = {
        pull: (tag, opts, cb) => cb(null, {}),
        modem: {followProgress: (stream, cb) => cb(null)},
        getService: () => ({inspect: async () => ({UpdateStatus: {State: 'completed'}})}),
    };
    const service = {ID: 's1', repoSha,
        Spec: {Name: 'myapp_web', TaskTemplate: {ContainerSpec: {Image: `${TAG}@${repoSha}`}}}};
    const state = {servicesByTag: {[TAG]: {s1: service}}, containers: {}, tags: []};
    const emitter = new EventEmitter();
    pullup({emitter, state, docker});
    const done = new Promise(r => emitter.on('update', r));
    return {emitter, state, done, finish: () => finishUpdate({})};
}

const tick = () => new Promise(r => setImmediate(r));

describe('pullup service dedupe', () => {
    let log;
    beforeEach(() => { log = jest.spyOn(console, 'log').mockImplementation(() => {}); });
    afterEach(() => log.mockRestore());

    test('skips a push for the digest the service already runs', async () => {
        const {emitter} = setup('sha256:old');
        emitter.emit('push', {tag: TAG, digest: 'sha256:old'});
        await tick();
        expect(pshell).not.toHaveBeenCalled();
    });

    test('rolls once when the same push arrives twice', async () => {
        const {emitter, state, done, finish} = setup('sha256:old');
        emitter.emit('push', {tag: TAG, digest: 'sha256:new'});
        await tick();
        emitter.emit('push', {tag: TAG, digest: 'sha256:new'});
        await tick();
        expect(pshell).toHaveBeenCalledTimes(1);
        expect(pshell.mock.calls[0][0]).toContain(`--image ${TAG}@sha256:new myapp_web`);
        finish();
        await done;
        expect(state.updatingTo).toEqual({});
    });
});
