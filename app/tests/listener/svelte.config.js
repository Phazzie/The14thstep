// A separate loopback app. No production hooks, routes, credentials or database.
export default {
	kit: {
		files: { lib: '../../src/lib', appTemplate: '../../src/app.html' }
	}
};
