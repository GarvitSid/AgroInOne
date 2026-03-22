import React from "react";
import {
  BrowserRouter as Router,
  Navigate,
  Route,
  Routes
} from "react-router-dom";
import './App.css';
import Home from "./routes/Home";
import Schemes from "./routes/Schemes";
import Helpdesk from "./routes/Helpdesk";
import PredictCrop from "./routes/PredictCrop";
import Profile from "./routes/Profile";
import NotFound from "./routes/NotFound";
import ProtectedRoute from "./components/ProtectedRoute";
import Footer from "./components/Footer";

function App() {
  return (
    <Router>
      <div className="app-shell">
        <div className="app-content">
          <Routes>
            <Route exact path="/" element={<Home />} />
            <Route exact path="/schemes" element={<Schemes />} />
            <Route exact path="/helpdesk" element={<Helpdesk />} />
            <Route exact path="/predict" element={<Navigate to="/predict/crop" replace />} />
            <Route exact path="/predict/crop" element={<PredictCrop />} />
            <Route
              path="/profile"
              element={
                <ProtectedRoute>
                  <Profile />
                </ProtectedRoute>
              }
            />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </div>
        <Footer />
      </div>
    </Router>
  );
}

export default App;

