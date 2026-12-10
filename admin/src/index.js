const express = require('express');
const session = require('express-session');
const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config();

const authRoutes = require('./routes/auth.routes');
const dashboardRoutes = require('./routes/dashboard.routes');
const usersRoutes = require('./routes/users.routes');
const revenueRoutes = require('./routes/revenue.routes');
const aiRoutes = require('./routes/ai.routes');
const runsRoutes = require('./routes/runs.routes');
const strengthRoutes = require('./routes/strength.routes');
const coachesRoutes = require('./routes/coaches.routes');
const notificationsRoutes = require('./routes/notifications.routes');
const feedbacksRoutes = require('./routes/feedbacks.routes');
const contactRoutes = require('./routes/contact.routes');
const launchRoutes = require('./routes/launch.routes');
const bureauRoutes = require('./routes/bureau.routes');
const demandeDemoRoutes = require('./routes/demande-demo.routes');
const spacesRoutes = require('./routes/spaces.routes');
const chefDeBureau = require('./bureau/chef');

const app = express();
const PORT = process.env.PORT || 4000;

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
// Render passe par un proxy : l'IP du visiteur (pour les limites de requêtes) est dans X-Forwarded-For.
app.set('trust proxy', 1);
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

app.use(session({
  secret: process.env.SESSION_SECRET || 'admin-secret-change-me',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 8 * 60 * 60 * 1000 } // 8h
}));

app.use('/', authRoutes);
app.use('/dashboard', dashboardRoutes);
app.use('/users', usersRoutes);
app.use('/revenue', revenueRoutes);
app.use('/ai', aiRoutes);
app.use('/runs', runsRoutes);
app.use('/strength', strengthRoutes);
app.use('/coaches', coachesRoutes);
app.use('/notifications', notificationsRoutes);
app.use('/feedbacks', feedbacksRoutes);
app.use('/contact', contactRoutes);
app.use('/launch', launchRoutes);
app.use('/bureau', bureauRoutes);
app.use('/spaces', spacesRoutes);
// Public, sans session : le formulaire de la page www.trainwise-app.com/demo.
app.use('/public/demande-demo', demandeDemoRoutes);

mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/trainwise')
  .then(() => {
    process.stdout.write(`Connected to MongoDB\n`);
    app.listen(PORT, () => process.stdout.write(`Trainwise Admin running on port ${PORT}\n`));
    chefDeBureau.demarrer();
  })
  .catch(err => console.error('MongoDB connection error:', err));
