import React from 'react';
import Card from 'react-bootstrap/Card';
import Container from 'react-bootstrap/Container';
import Row from 'react-bootstrap/Row';
import Col from 'react-bootstrap/Col';
import Button from 'react-bootstrap/Button';
import '../App.css';
import veggies from '../images/veggies.jpg';
import images from '../images/images.jpg';
import scheme from '../images/scheme.png';
import { Link } from 'react-router-dom';

function SecondCard() {
  return (
    <Container className="pb-5">
      <Row className="g-4">
        <Col md={4}>
          <Card className="feature-card h-100">
            <Card.Img variant="top" src={veggies} style={{ height: '12rem' }} />
            <Card.Body className="d-flex flex-column p-4">
              <Card.Title className="text-center">AI PREDICTIONS</Card.Title>
              <Card.Text className="card-below-text feature-preview mb-4">
                Get proactive crop recommendations based on soil nutrients and climate, paired with machine learning yield forecasts.
              </Card.Text>
              <Link to="/predict/crop" className="mt-auto">
                <Button variant="outline-success" className="w-100">Try Predictions</Button>
              </Link>
            </Card.Body>
          </Card>
        </Col>

        <Col md={4}>
          <Card className="feature-card h-100">
            <Card.Img variant="top" src={scheme} style={{ height: '12rem' }} />
            <Card.Body className="d-flex flex-column p-4">
              <Card.Title className="text-center">GOVERNMENT SCHEMES</Card.Title>
              <Card.Text className="card-below-text feature-preview mb-4">
                Explore key schemes with eligibility criteria in a clean layout that makes it easier to find the right support.
              </Card.Text>
              <Link to="/schemes" className="mt-auto">
                <Button variant="outline-success" className="w-100">Learn More</Button>
              </Link>
            </Card.Body>
          </Card>
        </Col>

        <Col md={4}>
          <Card className="feature-card h-100">
            <Card.Img variant="top" src={images} style={{ height: '12rem' }} />
            <Card.Body className="d-flex flex-column p-4">
              <Card.Title className="text-center">HELPDESK</Card.Title>
              <Card.Text className="card-below-text feature-preview mb-4">
                Friendly guidance and quick answers for farmers who need support, helpline contacts, or help getting started.
              </Card.Text>
              <Link to="/helpdesk" className="mt-auto">
                <Button variant="outline-success" className="w-100">Learn More</Button>
              </Link>
            </Card.Body>
          </Card>
        </Col>
      </Row>
    </Container>
  );
}

export default SecondCard;
