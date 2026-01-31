// Sample feedback data for testing (reduced to 10 items to avoid rate limits)
export const SAMPLE_FEEDBACK = [
    // Critical bugs
    { source: 'GitHub', title: 'Login page extremely slow on mobile', body: 'The login page takes 15+ seconds to load on mobile devices. Tested on iPhone 14 and Samsung Galaxy. This is blocking users from accessing the app.', product_area: 'auth', user_segment: 'pro' },
    { source: 'GitHub', title: 'Export CSV feature crashes with large datasets', body: 'Trying to export 10k+ rows causes the browser to freeze and eventually crash. Need better handling for large exports.', product_area: 'export', user_segment: 'pro' },
    { source: 'Support', title: 'Webhook failures', body: 'Webhooks stopped working yesterday. Getting 500 errors on our endpoint but logs show our server is fine.', product_area: 'integrations', user_segment: 'enterprise' },

    // Feature requests
    { source: 'GitHub', title: 'Feature request: Bulk actions', body: 'Would love to be able to select multiple items and perform actions on them at once instead of one by one.', product_area: 'ui', user_segment: 'enterprise' },
    { source: 'Reddit', title: 'Feature Request: Team collaboration', body: 'Would be amazing to have real-time collaboration features. Right now everyone works in silos which is inefficient.', product_area: 'collaboration', user_segment: 'enterprise' },

    // Positive feedback
    { source: 'Reddit', title: 'This app is a game changer!', body: 'Been using for 2 months and productivity has increased 3x. The AI features are incredible. Highly recommend!', product_area: 'general', user_segment: 'pro' },
    { source: 'Discord', title: 'Love the speed improvements!', body: 'Latest update made everything so much faster. Page loads are instant now. Great optimization work!', product_area: 'performance', user_segment: 'pro' },

    // Medium priority issues
    { source: 'Reddit', title: 'API documentation is confusing', body: 'Trying to integrate the API but the docs are really hard to follow. Examples are outdated and some endpoints aren\'t documented at all.', product_area: 'docs', user_segment: 'enterprise' },
    { source: 'Discord', title: 'Analytics dashboard is confusing', body: 'Too many metrics and charts. Hard to find what I\'m looking for. Needs better organization and filtering.', product_area: 'analytics', user_segment: 'pro' },
    { source: 'Email', title: 'Pricing page is confusing', body: 'Trying to understand difference between Pro and Enterprise plans. Feature comparison table doesn\'t make it clear what extra features Enterprise includes.', product_area: 'pricing', user_segment: 'free' },
];
