import React from 'react';
import { Button, Col, Container, Row } from 'react-bootstrap';
import { Link } from 'react-router-dom';
import '../App.css';
import heroFarm from '../images/hero-farm.jpg';

function CardLong() {
  return (
    <section className="hero-section">
      <Container>
        <Row className="hero-card align-items-stretch g-0">
          <Col lg={6} className="d-flex">
            <div className="hero-copy d-flex flex-column justify-content-center w-100">
              <span className="hero-eyebrow">Agro-tech platform</span>
              <h1 className="hero-title">
                Empowering Indian farmers with technology, clarity, and growth.
              </h1>
              <p className="hero-text fs-5 mb-0">
                Explore agricultural intelligence, practical AI predictions, and government scheme access in one modern, trustworthy experience.
              </p>
              <div className="hero-actions">
                <Link to="/schemes">
                  <Button variant="primary" size="lg">Explore Schemes</Button>
                </Link>
                <Link to="/predict/crop">
                  <Button variant="outline-success" size="lg">Try Predictions</Button>
                </Link>
              </div>
            </div>
          </Col>
          <Col lg={6} className="hero-media">
            <img src={heroFarm} alt="Farmers working in a field" />
          </Col>
        </Row>
      </Container>
    </section>
  );
}

export default CardLong;
