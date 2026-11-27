const {parseMessage} = require('../pubsub');

describe('pubsub message parsing', () => {
    test('cloud build success emits one push per image', () => {
        const data = {results: {images: [
            {name: 'registry.example.com/myapp:v1', digest: 'sha256:aaa'},
            {name: 'registry.example.com/web:v1', digest: 'sha256:bbb'},
        ]}};
        expect(parseMessage({status: 'SUCCESS'}, data)).toEqual({pushes: [
            {tag: 'registry.example.com/myapp:v1', digest: 'sha256:aaa', source: 'cloud build'},
            {tag: 'registry.example.com/web:v1', digest: 'sha256:bbb', source: 'cloud build'},
        ]});
    });

    test('other cloud build statuses are reported, not pushed', () => {
        expect(parseMessage({status: 'WORKING'}, {images: ['x']}))
            .toEqual({pushes: [], buildStatus: 'WORKING'});
        expect(parseMessage({status: 'SUCCESS'}, {results: {}}))
            .toEqual({pushes: [], buildStatus: 'SUCCESS'});
    });

    test('registry tagged insert becomes a push with a bare digest', () => {
        const data = {action: 'INSERT',
            digest: 'registry.example.com/myapp@sha256:ccc',
            tag: 'registry.example.com/myapp:v0.8'};
        expect(parseMessage({}, data)).toEqual({pushes: [
            {tag: 'registry.example.com/myapp:v0.8', digest: 'sha256:ccc', source: 'registry'},
        ]});
    });

    test('registry untagged inserts and deletes are ignored', () => {
        expect(parseMessage({}, {action: 'INSERT', digest: 'registry.example.com/myapp@sha256:ddd'}))
            .toEqual({pushes: []});
        expect(parseMessage({}, {action: 'DELETE', tag: 'registry.example.com/myapp:v1',
            digest: 'registry.example.com/myapp@sha256:eee'})).toEqual({pushes: []});
    });
});
